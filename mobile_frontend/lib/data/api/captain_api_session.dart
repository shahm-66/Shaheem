// The native Captain session: in-memory access token, secure refresh token,
// one coalesced refresh, and the one-refresh-then-one-retry rule.

import 'dart:async';

import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/modules/auth/auth_api.dart';
import 'package:mobile_frontend/data/api/modules/auth/auth_dtos.dart';
import 'package:mobile_frontend/data/storage/session_credential_store.dart';

/// Owns the `captain_mobile` session for every authorized feature module
/// (docs/backend/AUTHORIZATION_AND_SESSIONS.md §6–§7):
///
/// - the access token lives in memory only; the refresh token in
///   [SessionCredentialStore] (platform secure storage);
/// - simultaneous refreshes share one request, because each refresh token
///   is single-use and a second presentation would revoke the session;
/// - an authorized call rejected with `401` refreshes once and retries once
///   (the retry resends the same request, so an idempotency key and payload
///   are preserved); still `401` → [ApiSessionExpired];
/// - a refused refresh (`401 invalid_refresh_token`) clears local
///   credentials → [ApiSessionExpired]; a network failure, `5xx`, `429` or
///   `403 team_access_denied` during refresh keeps them and rethrows.
/// - an answer belongs to the session that asked for it. After a sign-out or
///   another sign-in, a late refresh never restores the closed session, a
///   late `401` never ends the new one, and the caller gets
///   [ApiSessionSuperseded].
///
/// Nothing here logs a token or a password.
class CaptainApiSession {
  CaptainApiSession({required this._authApi, required this._store});

  final AuthApi _authApi;
  final SessionCredentialStore _store;

  String? _accessToken;
  Future<AuthTokensDto>? _refreshing;

  /// Identity of the current session: renewed when a sign-in starts and when
  /// a session ends, never by a refresh. Work that started under another
  /// value is stale.
  int _epoch = 0;

  /// The last queued storage write. Secure storage is asynchronous, so writes
  /// run one at a time and in order: a late save can't land after a clear.
  Future<void> _storeQueue = Future.value();

  /// Whether a refresh token is stored (local check only).
  Future<bool> hasStoredSession() async =>
      (await _store.readRefreshToken()) != null;

  /// Signs in and stores the new refresh token. A response without one
  /// (a browser-style answer) is [ApiMalformedResponse]. A sign-out or a
  /// newer sign-in meanwhile revokes the new session and throws
  /// [ApiSessionSuperseded].
  Future<AuthTokensDto> signIn({
    required String username,
    required String password,
  }) async {
    final epoch = _startEpoch();
    final tokens = await _authApi.login(username: username, password: password);
    final refresh = tokens.refreshToken;
    if (refresh == null) throw const ApiMalformedResponse(200);
    await _keep(tokens, refresh, epoch);
    return tokens;
  }

  /// Rotates the stored refresh token. Concurrent callers share one call.
  Future<AuthTokensDto> refresh() {
    final running = _refreshing;
    if (running != null) return running;
    late final Future<AuthTokensDto> mine;
    mine = _rotate(_epoch).whenComplete(() {
      // A newer session may already have its own refresh: leave that one.
      if (identical(_refreshing, mine)) _refreshing = null;
    });
    return _refreshing = mine;
  }

  Future<AuthTokensDto> _rotate(int epoch) async {
    final stored = await _store.readRefreshToken();
    _ensureCurrent(epoch);
    if (stored == null) {
      _accessToken = null;
      throw const ApiSessionExpired();
    }
    final AuthTokensDto tokens;
    try {
      tokens = await _authApi.refresh(stored);
    } on ApiProblem catch (problem) {
      _ensureCurrent(epoch);
      // Only a refusal of the credential ends the session (401
      // invalid_refresh_token, or 400 for a value the server can't read).
      if (problem.status == 401 || problem.status == 400) {
        await _clearLocal();
        throw const ApiSessionExpired();
      }
      rethrow;
    }
    final next = tokens.refreshToken;
    if (next == null) throw const ApiMalformedResponse(200);
    await _keep(tokens, next, epoch);
    return tokens;
  }

  /// Runs [send] with a valid access token, refreshing once on `401`.
  ///
  /// A token that another call has already renewed is retried with the new
  /// one, without a second refresh. The retry always runs as the session that
  /// started the call, never as another account.
  Future<T> authorized<T>(Future<T> Function(String accessToken) send) async {
    final epoch = _epoch;
    final token = _accessToken ?? (await refresh()).accessToken;
    try {
      final result = await send(token);
      _ensureCurrent(epoch);
      return result;
    } on ApiProblem catch (problem) {
      _ensureCurrent(epoch);
      if (problem.status != 401) rethrow;
    }
    final renewed = _accessToken;
    final fresh = renewed != null && renewed != token
        ? renewed
        : (await refresh()).accessToken;
    _ensureCurrent(epoch);
    try {
      final result = await send(fresh);
      _ensureCurrent(epoch);
      return result;
    } on ApiProblem catch (problem) {
      _ensureCurrent(epoch);
      if (problem.status == 401) {
        await _clearLocal();
        throw const ApiSessionExpired();
      }
      rethrow;
    }
  }

  /// Signs out: revokes the server session when an access token is in
  /// memory (best effort), and always clears local credentials. A failed
  /// server call never keeps the user signed in; the server session then
  /// ends on its own at its fixed expiry.
  Future<void> signOut() async {
    final token = _accessToken;
    await _clearLocal();
    if (token != null) await _revoke(token);
  }

  /// Makes everything still running for the previous session stale.
  int _startEpoch() {
    _refreshing = null;
    return ++_epoch;
  }

  void _ensureCurrent(int epoch) {
    if (epoch != _epoch) throw const ApiSessionSuperseded();
  }

  /// Saves the tokens of a sign-in or refresh that started under [epoch]. If
  /// the session was closed or replaced meanwhile, nothing is kept and the
  /// server session that just answered is revoked: its only refresh token
  /// is dropped here, so nobody could use or end it later.
  Future<void> _keep(AuthTokensDto tokens, String refresh, int epoch) async {
    await _enqueue(() async {
      if (epoch == _epoch) await _store.writeRefreshToken(refresh);
    });
    if (epoch != _epoch) {
      unawaited(_revoke(tokens.accessToken));
      throw const ApiSessionSuperseded();
    }
    _accessToken = tokens.accessToken;
  }

  /// Runs one storage write after the ones before it. A failure reaches this
  /// caller only and does not stop later writes.
  Future<void> _enqueue(Future<void> Function() write) {
    final run = _storeQueue.then((_) => write());
    _storeQueue = run.then((_) {}, onError: (Object _) {});
    return run;
  }

  /// Best-effort server sign-out.
  Future<void> _revoke(String accessToken) async {
    try {
      await _authApi.logout(accessToken);
    } on Object {
      // The local sign-out already happened; see [signOut].
    }
  }

  Future<void> _clearLocal() async {
    _startEpoch();
    _accessToken = null;
    try {
      await _enqueue(_store.clear);
    } on Object {
      // A leftover value is refused by the server on the next refresh.
    }
  }
}
