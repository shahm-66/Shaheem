// Session routes of the SHAHM API for the native Captain client.

import 'package:mobile_frontend/data/api/api_transport.dart';
import 'package:mobile_frontend/data/api/modules/auth/auth_dtos.dart';
import 'package:mobile_frontend/data/api/string_api.dart';

/// `POST /auth/login`, `/auth/refresh`, `/auth/logout` and `GET /auth/me`
/// as the `captain_mobile` client (docs/backend/AUTHORIZATION_AND_SESSIONS.md
/// §6): the refresh token travels in the body, no `Origin` is sent, and
/// logout uses the Bearer token only. Raw calls only — session state,
/// storage and the refresh rule live in `CaptainApiSession`.
class AuthApi {
  const AuthApi(this._transport);

  /// The `clientType` of this app; the server binds it to the Captain role.
  static const String clientType = 'captain_mobile';

  final ShahmApiTransport _transport;

  /// Signs in. The password is sent exactly as typed and never kept here.
  Future<AuthTokensDto> login({
    required String username,
    required String password,
  }) async {
    final response = await _transport.send(
      'POST',
      StringApi.login,
      jsonBody: {
        'username': username,
        'password': password,
        'clientType': clientType,
      },
    );
    return AuthTokensDto.fromJson(response.jsonObject(), response.statusCode);
  }

  /// Rotates [refreshToken] (single use) into a new token pair.
  Future<AuthTokensDto> refresh(String refreshToken) async {
    final response = await _transport.send(
      'POST',
      StringApi.refresh,
      jsonBody: {'refreshToken': refreshToken},
    );
    return AuthTokensDto.fromJson(response.jsonObject(), response.statusCode);
  }

  /// Revokes the current session on the server.
  Future<void> logout(String accessToken) => _transport.send(
    'POST',
    StringApi.logout,
    headers: ShahmApiTransport.bearer(accessToken),
  );

  /// The signed-in account.
  Future<AuthUserDto> me(String accessToken) async {
    final response = await _transport.send(
      'GET',
      StringApi.me,
      headers: ShahmApiTransport.bearer(accessToken),
    );
    return AuthUserDto.fromJson(response.jsonObject(), response.statusCode);
  }
}
