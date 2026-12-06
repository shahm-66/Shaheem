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
///
/// Nothing here logs a token or a password.
class CaptainApiSession {
  CaptainApiSession({required this._authApi, required this._store});

  final AuthApi _authApi;
  final SessionCredentialStore _store;

  String? _accessToken;
  Future<AuthTokensDto>? _refreshing;

  /// Whether a refresh token is stored (local check only).
  Future<bool> hasStoredSession() async =>
      (await _store.readRefreshToken()) != null;

  /// Signs in and stores the new refresh token. A response without one
  /// (a browser-style answer) is [ApiMalformedResponse].
  Future<AuthTokensDto> signIn({
    required String username,
    required String password,
  }) async {
    final tokens = await _authApi.login(username: username, password: password);
    final refresh = tokens.refreshToken;
    if (refresh == null) throw const ApiMalformedResponse(200);
    await _store.writeRefreshToken(refresh);
    _accessToken = tokens.accessToken;
    return tokens;
  }

  /// Rotates the stored refresh token. Concurrent callers share one call.
  Future<AuthTokensDto> refresh() =>
      _refreshing ??= _rotate().whenComplete(() => _refreshing = null);

  Future<AuthTokensDto> _rotate() async {
    final stored = await _store.readRefreshToken();
    if (stored == null) {
      _accessToken = null;
      throw const ApiSessionExpired();
    }
    final AuthTokensDto tokens;
    try {
      tokens = await _authApi.refresh(stored);
    } on ApiProblem catch (problem) {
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
    await _store.writeRefreshToken(next);
    _accessToken = tokens.accessToken;
    return tokens;
  }

  /// Runs [send] with a valid access token, refreshing once on `401`.
  Future<T> authorized<T>(Future<T> Function(String accessToken) send) async {
    final token = _accessToken ?? (await refresh()).accessToken;
    try {
      return await send(token);
    } on ApiProblem catch (problem) {
      if (problem.status != 401) rethrow;
    }
    final fresh = await refresh();
    try {
      return await send(fresh.accessToken);
    } on ApiProblem catch (problem) {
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
    if (token == null) return;
    try {
      await _authApi.logout(token);
    } on Object {
      // See the doc comment: the local sign-out already happened.
    }
  }

  Future<void> _clearLocal() async {
    _accessToken = null;
    try {
      await _store.clear();
    } on Object {
      // A leftover value is refused by the server on the next refresh.
    }
  }
}
