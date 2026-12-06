// Unit tests for the «حسابي» rating read over `GET /captain/profile`.

import 'dart:async';
import 'dart:io' show SocketException;

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:mobile_frontend/data/api/captain_api_session.dart';
import 'package:mobile_frontend/data/api/modules/auth/auth_api.dart';
import 'package:mobile_frontend/data/api/modules/captain_profile/captain_profile_api.dart';
import 'package:mobile_frontend/data/repositories/captain_account_repository_api.dart';
import 'package:mobile_frontend/domain/errors/captain_account_exceptions.dart';

import 'api_test_support.dart';

Map<String, Object?> profile(Object? rating, {String? ratedAt}) => {
  'userId': '11111111-1111-4111-8111-111111111111',
  'username': 'captain.one',
  'fullName': 'كابتن تجريبي',
  'phoneNumber': '0791234567',
  'isActive': true,
  'isAvailable': false,
  'walletBalanceFils': 0,
  'rating': rating,
  'ratedAt': ratedAt,
};

void main() {
  late FakeServer server;

  CaptainAccountRepositoryApi build(
    FutureOr<http.Response> Function(http.Request) profileAnswer,
  ) {
    server = FakeServer(
      (r) => r.url.path.endsWith('/auth/refresh')
          ? tokens('a1', 'r2')
          : profileAnswer(r),
    );
    final transport = server.transport();
    final session = CaptainApiSession(
      authApi: AuthApi(transport),
      store: MemorySessionStore('r1'),
    );
    return CaptainAccountRepositoryApi(CaptainProfileApi(transport, session));
  }

  test(
    '0 is a real rating; null is not rated yet; a numeric string is read',
    () async {
      final rated0 = await build(
        (_) => jsonResponse(200, profile(0, ratedAt: '2026-12-05T10:00:00Z')),
      ).getRating();
      expect(rated0.value, 0);
      expect(rated0.isRated, isTrue);
      expect(rated0.ratedAt, DateTime.utc(2026, 12, 5, 10));
      expect(
        server.to('/captain/profile').single.headers['Authorization'],
        'Bearer a1',
      );

      final unrated = await build(
        (_) => jsonResponse(200, profile(null)),
      ).getRating();
      expect(unrated.isRated, isFalse);

      expect(
        (await build(
          (_) => jsonResponse(200, profile('4.25')),
        ).getRating()).value,
        4.25,
      );
    },
  );

  test('failures are typed and never a value', () async {
    await expectLater(
      build((_) => throw const SocketException('down')).getRating(),
      throwsA(isA<CaptainAccountNetworkUnavailableException>()),
    );
    for (final answer in [
      problemResponse(503, 'service_unavailable'),
      jsonResponse(200, {'rating': 'x'}),
    ]) {
      await expectLater(
        build((_) => answer).getRating(),
        throwsA(isA<CaptainAccountServiceUnavailableException>()),
      );
    }
  });

  test(
    'deletion has no server contract yet: not configured, nothing sent',
    () async {
      final repo = build((_) => throw StateError('no request expected'));
      await expectLater(
        repo.requestAccountDeletion(),
        throwsA(isA<CaptainAccountBackendNotConfiguredException>()),
      );
      expect(server.requests, isEmpty);
    },
  );
}
