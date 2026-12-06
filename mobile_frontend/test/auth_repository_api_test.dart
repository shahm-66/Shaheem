// Unit tests for the real AuthRepository: sign-in failure mapping, session
// restore through one refresh, the cached profile, and sign-out.

import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_frontend/data/api/captain_api_session.dart';
import 'package:mobile_frontend/data/api/modules/auth/auth_api.dart';
import 'package:mobile_frontend/data/repositories/auth_repository_api.dart';
import 'package:mobile_frontend/domain/errors/auth_exceptions.dart';
import 'dart:io' show SocketException;
import 'package:http/http.dart' as http;
import 'dart:async';

import 'api_test_support.dart';

void main() {
  late FakeServer server;
  late MemorySessionStore store;
  late AuthRepositoryApi repo;

  void build(
    FutureOr<http.Response> Function(http.Request) handler, {
    String? stored,
  }) {
    server = FakeServer(handler);
    store = MemorySessionStore(stored);
    final authApi = AuthApi(server.transport());
    repo = AuthRepositoryApi(
      session: CaptainApiSession(authApi: authApi, store: store),
      authApi: authApi,
    );
  }

  group('signIn', () {
    test(
      'success caches the Captain for getCurrentUser (no second request)',
      () async {
        build((_) => tokens('a1', 'r1'));
        await repo.signIn(username: 'captain.one', password: 'secret');
        final user = await repo.getCurrentUser();
        expect(user.id, '11111111-1111-4111-8111-111111111111');
        expect(user.displayName, 'كابتن تجريبي');
        expect(server.requests, hasLength(1));
        expect(store.value, 'r1');
      },
    );

    final cases = <String, (http.Response Function(), Matcher)>{
      '401 invalid_credentials': (
        () => problemResponse(401, 'invalid_credentials'),
        isA<InvalidCredentialsException>(),
      ),
      '400 validation_failed': (
        () => problemResponse(400, 'validation_failed'),
        isA<InvalidCredentialsException>(),
      ),
      '503': (
        () => problemResponse(503, 'service_unavailable'),
        isA<ServiceUnavailableException>(),
      ),
      '403 team_access_denied': (
        () => problemResponse(403, 'team_access_denied'),
        isA<ServiceUnavailableException>(),
      ),
      'non-JSON 502': (
        () => http.Response('<html/>', 502),
        isA<ServiceUnavailableException>(),
      ),
    };
    cases.forEach((name, c) {
      test('$name → ${c.$2.describe(StringDescription())}', () async {
        build((_) => c.$1());
        await expectLater(
          repo.signIn(username: 'u', password: 'p'),
          throwsA(c.$2),
        );
        expect(store.value, isNull);
      });
    });

    test('429 carries Retry-After', () async {
      build(
        (_) => problemResponse(
          429,
          'rate_limited',
          headers: {'retry-after': '30'},
        ),
      );
      await expectLater(
        repo.signIn(username: 'u', password: 'p'),
        throwsA(
          isA<AuthRateLimitedException>().having(
            (e) => e.retryAfter,
            'retryAfter',
            const Duration(seconds: 30),
          ),
        ),
      );
    });

    test('no connection → network unavailable', () async {
      build((_) => throw const SocketException('down'));
      await expectLater(
        repo.signIn(username: 'u', password: 'p'),
        throwsA(isA<NetworkUnavailableException>()),
      );
    });

    test(
      'a non-Captain account is refused and not kept on the device',
      () async {
        build(
          (r) => r.url.path.endsWith('/auth/login')
              ? tokens('a1', 'r1', role: 'Admin')
              : jsonResponse(200, {}),
        );
        await expectLater(
          repo.signIn(username: 'u', password: 'p'),
          throwsA(isA<InvalidProfileException>()),
        );
        expect(store.value, isNull);
      },
    );
  });

  group('session restore', () {
    test('no stored token → no session, no request', () async {
      build((_) => throw StateError('no request expected'));
      expect(await repo.hasStoredSession(), isFalse);
      expect(server.requests, isEmpty);
    });

    test(
      'validateSession rotates once and serves that user; later reads use /auth/me',
      () async {
        build(
          (r) => r.url.path.endsWith('/auth/refresh')
              ? tokens('a2', 'r2')
              : jsonResponse(200, meJson(fullName: null)),
          stored: 'r1',
        );
        expect(await repo.hasStoredSession(), isTrue);
        await repo.validateSession();
        expect((await repo.getCurrentUser()).displayName, 'كابتن تجريبي');
        expect(server.to('/auth/me'), isEmpty);
        // A later explicit read goes to the server; no full name → username.
        expect((await repo.getCurrentUser()).displayName, 'captain.one');
        expect(
          server.to('/auth/me').single.headers['Authorization'],
          'Bearer a2',
        );
        expect(store.value, 'r2');
      },
    );

    test('a refused refresh token → session invalid and cleared', () async {
      build((_) => problemResponse(401, 'invalid_refresh_token'), stored: 'r1');
      await expectLater(
        repo.validateSession(),
        throwsA(isA<SessionInvalidException>()),
      );
      expect(store.value, isNull);
    });

    test(
      '5xx, timeout-like failures and the team gate keep the session',
      () async {
        for (final answer in [
          problemResponse(503, 'service_unavailable'),
          problemResponse(403, 'team_access_denied'),
        ]) {
          build((_) => answer, stored: 'r1');
          await expectLater(
            repo.validateSession(),
            throwsA(isA<ServiceUnavailableException>()),
          );
          expect(store.value, 'r1');
        }
      },
    );

    test('a malformed profile is invalid, a failed one unavailable', () async {
      build(
        (r) => r.url.path.endsWith('/auth/refresh')
            ? tokens('a2', 'r2')
            : jsonResponse(200, {'userId': ''}),
        stored: 'r1',
      );
      await repo.validateSession();
      await repo.getCurrentUser(); // cached
      await expectLater(
        repo.getCurrentUser(),
        throwsA(isA<InvalidProfileException>()),
      );
      server.handler = (r) => problemResponse(503, 'service_unavailable');
      await expectLater(
        repo.getCurrentUser(),
        throwsA(isA<ProfileUnavailableException>()),
      );
    });
  });

  test(
    'clearSession revokes on the server and forgets the device credential',
    () async {
      build(
        (r) => r.url.path.endsWith('/auth/login')
            ? tokens('a1', 'r1')
            : jsonResponse(200, {
                'userId': 'x',
                'changedAt': '2026-12-06T09:00:00Z',
              }),
      );
      await repo.signIn(username: 'u', password: 'p');
      await repo.clearSession();
      expect(server.to('/auth/logout'), hasLength(1));
      expect(store.value, isNull);
      expect(await repo.hasStoredSession(), isFalse);
    },
  );
}
