// AuthRepository over the real SHAHM session API (native Captain client).

import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/captain_api_session.dart';
import 'package:mobile_frontend/data/api/modules/auth/auth_api.dart';
import 'package:mobile_frontend/data/api/modules/auth/auth_dtos.dart';
import 'package:mobile_frontend/data/models/app_user_model.dart';
import 'package:mobile_frontend/domain/entities/app_user.dart';
import 'package:mobile_frontend/domain/errors/auth_exceptions.dart';
import 'package:mobile_frontend/domain/repositories/auth_repository.dart';

/// Real sign-in, session restore, current user and sign-out for the
/// Captain app (`captain_mobile`, docs/backend/AUTHORIZATION_AND_SESSIONS.md).
///
/// - [validateSession] rotates the stored refresh token (the one request
///   that proves the session) and caches the user it returns, which the next
///   [getCurrentUser] serves without a second request;
/// - [getCurrentUser] otherwise reads `GET /auth/me` through the session;
/// - only a refused credential (or a still-rejected call after one refresh)
///   is "session invalid"; network failures, timeouts, `5xx`, `429` and
///   `403 team_access_denied` keep the session and report "unavailable";
/// - the server answers every sign-in refusal with the same
///   `invalid_credentials` (wrong password, unknown user, inactive account,
///   wrong portal), so this app cannot and does not tell them apart.
class AuthRepositoryApi implements AuthRepository {
  AuthRepositoryApi({required this._session, required this._authApi});

  final CaptainApiSession _session;
  final AuthApi _authApi;

  /// The user from the last login/refresh, served once by [getCurrentUser].
  AppUser? _cachedUser;

  @override
  Future<bool> hasStoredSession() async {
    try {
      return await _session.hasStoredSession();
    } on Object {
      return false;
    }
  }

  @override
  Future<void> validateSession() async {
    try {
      final tokens = await _session.refresh();
      _cachedUser = _toUser(tokens.user);
    } on ApiSessionExpired {
      throw const SessionInvalidException();
    } on ApiFailure {
      // Network, timeout, 5xx, 429, team gate or an unreadable answer:
      // not proof that the session is gone (AUTHORIZATION_AND_SESSIONS §7).
      throw const ServiceUnavailableException();
    }
  }

  @override
  Future<AppUser> getCurrentUser() async {
    final cached = _cachedUser;
    if (cached != null) {
      _cachedUser = null;
      return cached;
    }
    try {
      final user = await _session.authorized(_authApi.me);
      return _toUser(user);
    } on ApiSessionExpired {
      throw const SessionInvalidException();
    } on ApiMalformedResponse {
      throw const InvalidProfileException();
    } on ApiFailure {
      throw const ProfileUnavailableException();
    }
  }

  @override
  Future<void> signIn({
    required String username,
    required String password,
  }) async {
    _cachedUser = null;
    try {
      final tokens = await _session.signIn(
        username: username,
        password: password,
      );
      _cachedUser = _toUser(tokens.user);
    } on InvalidProfileException {
      // Not a Captain account (the server should never allow this for
      // captain_mobile): never keep such a session on this device.
      await _session.signOut();
      rethrow;
    } on ApiConnectivityFailure {
      throw const NetworkUnavailableException();
    } on ApiTimeoutFailure {
      throw const ServiceUnavailableException();
    } on ApiProblem catch (problem) {
      throw switch ((problem.status, problem.code)) {
        (401, _) ||
        (400, 'validation_failed') => const InvalidCredentialsException(),
        (429, _) => AuthRateLimitedException(retryAfter: problem.retryAfter),
        (final status, _) when status >= 500 =>
          const ServiceUnavailableException(),
        // 403 team_access_denied (a Staging gate) and anything unexpected:
        // nothing was decided about the credentials.
        _ => const ServiceUnavailableException(),
      };
    } on ApiFailure {
      throw const ServiceUnavailableException();
    }
  }

  @override
  Future<void> clearSession() async {
    _cachedUser = null;
    await _session.signOut();
  }

  /// The server's account → the domain user. This app serves Captains only
  /// (D-A42); any other role is an invalid profile.
  static AppUser _toUser(AuthUserDto user) {
    if (user.role.toLowerCase() != 'captain') {
      throw const InvalidProfileException();
    }
    return AppUserModel(
      id: user.userId,
      displayName: user.fullName ?? user.username,
      role: user.role,
    ).toEntity();
  }
}
