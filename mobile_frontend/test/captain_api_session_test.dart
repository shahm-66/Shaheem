// Unit tests for the native Captain session: secure refresh storage, one
// coalesced refresh, one refresh + one retry, and what ends a session.

import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/captain_api_session.dart';
import 'package:mobile_frontend/data/api/modules/auth/auth_api.dart';

import 'api_test_support.dart';

void main() {
  late FakeServer server;
  late MemorySessionStore store;
  late CaptainApiSession session;

  void build(
    FutureOr<http.Response> Function(http.Request) handler, {
    String? stored,
  }) {
    server = FakeServer(handler);
    store = MemorySessionStore(stored);
    session = CaptainApiSession(
      authApi: AuthApi(server.transport()),
      store: store,
    );
  }

  test(
    'sign-in sends captain_mobile and stores only the refresh token',
    () async {
      build((_) => tokens('access-1', 'refresh-1'));
      final result = await session.signIn(
        username: 'captain.one',
        password: 'p w',
      );
      final body = jsonDecode(server.to('/auth/login').single.body);
      expect(body, {
        'username': 'captain.one',
        'password': 'p w',
        'clientType': 'captain_mobile',
      });
      expect(store.value, 'refresh-1');
      expect(result.toString(), isNot(contains('access-1')));
    },
  );

  test('a login answer without a refresh token is malformed', () async {
    build(
      (_) => jsonResponse(200, {
        'accessToken': 'a',
        'accessTokenExpiresAt': '2026-12-06T09:15:00Z',
        'sessionExpiresAt': '2027-01-05T09:00:00Z',
        'user': meJson(),
      }),
    );
    expect(
      session.signIn(username: 'u', password: 'p'),
      throwsA(isA<ApiMalformedResponse>()),
    );
  });

  test('simultaneous refreshes share one request (single-use token)', () async {
    final gate = Completer<http.Response>();
    build((_) => gate.future, stored: 'refresh-0');
    final a = session.refresh();
    final b = session.refresh();
    gate.complete(tokens('access-1', 'refresh-1'));
    await Future.wait([a, b]);
    expect(server.to('/auth/refresh'), hasLength(1));
    expect(jsonDecode(server.to('/auth/refresh').single.body), {
      'refreshToken': 'refresh-0',
    });
    expect(store.value, 'refresh-1');
  });

  test(
    '401 → one refresh → one retry with the same request (same idempotency key)',
    () async {
      var calls = 0;
      build((r) {
        if (r.url.path.endsWith('/auth/login')) {
          return tokens('access-1', 'refresh-1');
        }
        if (r.url.path.endsWith('/auth/refresh')) {
          return tokens('access-2', 'refresh-2');
        }
        calls++;
        return calls == 1
            ? problemResponse(401, 'invalid_session')
            : jsonResponse(200, {'ok': true});
      });
      await session.signIn(username: 'u', password: 'p');
      final result = await session.authorized((token) async {
        final response = await server.transport().send(
          'POST',
          '/admin/thing',
          headers: {
            'Authorization': 'Bearer $token',
            'Idempotency-Key': 'op-1',
          },
          jsonBody: {'v': 1},
        );
        return response.jsonObject();
      });
      expect(result, {'ok': true});
      expect(server.to('/auth/refresh'), hasLength(1));
      final thing = server.to('/admin/thing');
      expect(thing, hasLength(2));
      expect(thing.map((r) => r.headers['Idempotency-Key']).toSet(), {'op-1'});
      expect(thing.map((r) => r.body).toSet(), {
        jsonEncode({'v': 1}),
      });
      expect(thing.first.headers['Authorization'], 'Bearer access-1');
      expect(thing.last.headers['Authorization'], 'Bearer access-2');
      expect(store.value, 'refresh-2');
    },
  );

  test(
    'still 401 after the refresh → session expired and credentials cleared',
    () async {
      build(
        (r) => r.url.path.endsWith('/auth/refresh')
            ? tokens('access-2', 'refresh-2')
            : problemResponse(401, 'invalid_session'),
        stored: 'refresh-1',
      );
      await expectLater(
        session.authorized(
          (t) => server.transport().send(
            'GET',
            '/auth/me',
            headers: {'Authorization': 'Bearer $t'},
          ),
        ),
        throwsA(isA<ApiSessionExpired>()),
      );
      expect(store.value, isNull);
    },
  );

  test(
    'a refused refresh clears; 5xx, network or the team gate keep the token',
    () async {
      build(
        (_) => problemResponse(401, 'invalid_refresh_token'),
        stored: 'refresh-1',
      );
      await expectLater(session.refresh(), throwsA(isA<ApiSessionExpired>()));
      expect(store.value, isNull);

      for (final answer in [
        problemResponse(503, 'service_unavailable'),
        problemResponse(403, 'team_access_denied'),
        problemResponse(429, 'rate_limited'),
      ]) {
        build((_) => answer, stored: 'refresh-1');
        await expectLater(session.refresh(), throwsA(isA<ApiProblem>()));
        expect(store.value, 'refresh-1');
      }
    },
  );

  test('team_access_denied on a call never triggers a refresh', () async {
    build(
      (r) => r.url.path.endsWith('/auth/refresh')
          ? tokens('access-1', 'refresh-2')
          : problemResponse(403, 'team_access_denied'),
      stored: 'refresh-1',
    );
    await expectLater(
      session.authorized(
        (t) => server.transport().send(
          'GET',
          '/captain/profile',
          headers: {'Authorization': 'Bearer $t'},
        ),
      ),
      throwsA(isA<ApiProblem>()),
    );
    // One refresh to obtain the first token; none because of the 403.
    expect(server.to('/auth/refresh'), hasLength(1));
    expect(store.value, 'refresh-2');
  });

  test(
    'sign-out revokes with the Bearer token and clears even if the server fails',
    () async {
      build(
        (r) => r.url.path.endsWith('/auth/login')
            ? tokens('access-1', 'refresh-1')
            : problemResponse(503, 'service_unavailable'),
      );
      await session.signIn(username: 'u', password: 'p');
      await session.signOut();
      final logout = server.to('/auth/logout').single;
      expect(logout.headers['Authorization'], 'Bearer access-1');
      expect(store.value, isNull);
      expect(await session.hasStoredSession(), isFalse);
    },
  );
}
