// Shared helpers for the API-layer tests: a scripted fake SHAHM server and
// an in-memory refresh-token store.

import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mobile_frontend/data/api/api_transport.dart';
import 'package:mobile_frontend/data/storage/session_credential_store.dart';

/// In-memory [SessionCredentialStore].
class MemorySessionStore implements SessionCredentialStore {
  MemorySessionStore([this.value]);

  String? value;

  @override
  Future<String?> readRefreshToken() async => value;

  @override
  Future<void> writeRefreshToken(String v) async => value = v;

  @override
  Future<void> clear() async => value = null;
}

/// A JSON response.
http.Response jsonResponse(
  int status,
  Object body, {
  Map<String, String>? headers,
}) => http.Response(
  jsonEncode(body),
  status,
  headers: {'content-type': 'application/json', ...?headers},
);

/// An RFC 9457 problem response.
http.Response problemResponse(
  int status,
  String code, {
  Map<String, String>? headers,
}) => jsonResponse(status, {'status': status, 'code': code}, headers: headers);

/// A `MeDto` for [role].
Map<String, Object?> meJson({
  String role = 'Captain',
  String? fullName = 'كابتن تجريبي',
}) => {
  'userId': '11111111-1111-4111-8111-111111111111',
  'username': 'captain.one',
  'role': role,
  'fullName': fullName,
  'clientType': 'captain_mobile',
  'sessionExpiresAt': '2027-01-05T09:00:00+00:00',
};

/// A native `TokenResponse` (with a refresh token).
http.Response tokens(
  String access,
  String refresh, {
  String role = 'Captain',
}) => jsonResponse(200, {
  'tokenType': 'Bearer',
  'accessToken': access,
  'accessTokenExpiresAt': '2026-12-06T09:15:00+00:00',
  'sessionExpiresAt': '2027-01-05T09:00:00+00:00',
  'refreshToken': refresh,
  'user': meJson(role: role),
});

/// A scripted server: each request is recorded and answered by [handler].
class FakeServer {
  FakeServer(this.handler);

  FutureOr<http.Response> Function(http.Request request) handler;
  final List<http.Request> requests = [];

  ShahmApiTransport transport() => ShahmApiTransport(
    baseUri: Uri.parse('http://api.test'),
    client: MockClient((request) async {
      requests.add(request);
      return handler(request);
    }),
  );

  /// Requests to [path] (without the `/api/v1` prefix).
  List<http.Request> to(String path) =>
      requests.where((r) => r.url.path == '/api/v1$path').toList();
}
