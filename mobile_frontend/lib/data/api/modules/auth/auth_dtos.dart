// Transport shapes of the session routes (`docs/backend/API_CONTRACTS.md`).

import 'package:mobile_frontend/data/api/api_failure.dart';

/// `MeDto`: the signed-in account, without tokens or password data.
class AuthUserDto {
  const AuthUserDto({
    required this.userId,
    required this.username,
    required this.role,
    required this.clientType,
    required this.sessionExpiresAt,
    this.fullName,
  });

  /// Strict read: a missing identity field is [ApiMalformedResponse].
  factory AuthUserDto.fromJson(Object? json, int statusCode) {
    if (json is! Map<String, dynamic>) throw ApiMalformedResponse(statusCode);
    final userId = json['userId'];
    final username = json['username'];
    final role = json['role'];
    final clientType = json['clientType'];
    final expires = DateTime.tryParse('${json['sessionExpiresAt']}');
    if (userId is! String ||
        userId.isEmpty ||
        username is! String ||
        role is! String ||
        clientType is! String ||
        expires == null) {
      throw ApiMalformedResponse(statusCode);
    }
    final fullName = json['fullName'];
    return AuthUserDto(
      userId: userId,
      username: username,
      role: role,
      clientType: clientType,
      sessionExpiresAt: expires,
      fullName: fullName is String && fullName.isNotEmpty ? fullName : null,
    );
  }

  final String userId;
  final String username;

  /// `Admin`, `Merchant` or `Captain`.
  final String role;
  final String? fullName;
  final String clientType;
  final DateTime sessionExpiresAt;
}

/// `TokenResponse` from login and refresh. For the native Captain client the
/// body carries [refreshToken]; it is stored only in platform secure storage
/// and never logged ([toString] omits both tokens).
class AuthTokensDto {
  const AuthTokensDto({
    required this.accessToken,
    required this.accessTokenExpiresAt,
    required this.sessionExpiresAt,
    required this.user,
    this.refreshToken,
  });

  factory AuthTokensDto.fromJson(Map<String, dynamic> json, int statusCode) {
    final access = json['accessToken'];
    final accessExpires = DateTime.tryParse('${json['accessTokenExpiresAt']}');
    final sessionExpires = DateTime.tryParse('${json['sessionExpiresAt']}');
    final refresh = json['refreshToken'];
    if (access is! String ||
        access.isEmpty ||
        accessExpires == null ||
        sessionExpires == null) {
      throw ApiMalformedResponse(statusCode);
    }
    return AuthTokensDto(
      accessToken: access,
      accessTokenExpiresAt: accessExpires,
      sessionExpiresAt: sessionExpires,
      refreshToken: refresh is String && refresh.isNotEmpty ? refresh : null,
      user: AuthUserDto.fromJson(json['user'], statusCode),
    );
  }

  final String accessToken;
  final DateTime accessTokenExpiresAt;
  final DateTime sessionExpiresAt;
  final String? refreshToken;
  final AuthUserDto user;

  @override
  String toString() => 'AuthTokensDto(user: ${user.userId})';
}
