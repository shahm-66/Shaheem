// Unit tests for the shared transport: request shape and the typed
// separation of transport failures, API problems and unreadable answers.

import 'dart:async';
import 'dart:convert';
import 'dart:io' show SocketException;

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/api_transport.dart';

ShahmApiTransport transport(
  FutureOr<http.Response> Function(http.Request) handler, {
  Duration timeout = const Duration(seconds: 5),
}) => ShahmApiTransport(
  baseUri: Uri.parse('http://api.test'),
  timeout: timeout,
  client: MockClient((r) async => handler(r)),
);

Future<Object?> failureOf(Future<Object?> future) async {
  try {
    await future;
  } on ApiFailure catch (e) {
    return e;
  }
  return null;
}

void main() {
  test('JSON request to /api/v1<path>, Accept JSON, never an Origin', () async {
    late http.Request seen;
    final t = transport((r) {
      seen = r;
      return http.Response('{"ok":true}', 200);
    });
    final response = await t.send(
      'POST',
      '/auth/login',
      headers: {'Idempotency-Key': 'k-1'},
      jsonBody: {'a': 1},
    );
    expect(seen.url.toString(), 'http://api.test/api/v1/auth/login');
    expect(seen.headers['Accept'], 'application/json');
    expect(seen.headers['Content-Type'], startsWith('application/json'));
    expect(seen.headers['Idempotency-Key'], 'k-1');
    expect(
      seen.headers.keys.map((k) => k.toLowerCase()),
      isNot(contains('origin')),
    );
    expect(jsonDecode(seen.body), {'a': 1});
    expect(response.jsonObject(), {'ok': true});
  });

  test(
    'a problem keeps status, code, field codes, trace id and Retry-After',
    () async {
      final t = transport(
        (_) => http.Response(
          jsonEncode({
            'type': 'urn:shahm:problem:validation_failed',
            'title': 'Validation failed',
            'status': 400,
            'code': 'validation_failed',
            'traceId': '00-abc-01',
            'errors': {
              'username': ['username_unavailable'],
            },
          }),
          400,
          headers: {
            'content-type': 'application/problem+json',
            'retry-after': '7',
          },
        ),
      );
      final failure = await failureOf(t.send('GET', '/x')) as ApiProblem;
      expect(failure.status, 400);
      expect(failure.code, 'validation_failed');
      expect(failure.fieldErrors, {
        'username': ['username_unavailable'],
      });
      expect(failure.traceId, '00-abc-01');
      expect(failure.retryAfter, const Duration(seconds: 7));
      // Diagnostics never contain field values.
      expect(failure.toString(), isNot(contains('username_unavailable')));
    },
  );

  test('a non-JSON error page is still a problem, with no code', () async {
    final t = transport((_) => http.Response('<html>Bad gateway</html>', 502));
    final failure = await failureOf(t.send('GET', '/x')) as ApiProblem;
    expect(failure.status, 502);
    expect(failure.code, isNull);
  });

  test('team_access_denied is recognised as an environment gate', () async {
    final t = transport(
      (_) => http.Response('{"code":"team_access_denied","status":403}', 403),
    );
    final failure = await failureOf(t.send('GET', '/x')) as ApiProblem;
    expect(failure.isTeamAccessDenied, isTrue);
  });

  test('connection failure and timeout are transport failures', () async {
    expect(
      await failureOf(
        transport((_) => throw const SocketException('down')).send('GET', '/x'),
      ),
      isA<ApiConnectivityFailure>(),
    );
    expect(
      await failureOf(
        transport(
          (_) => Completer<http.Response>().future,
          timeout: const Duration(milliseconds: 10),
        ).send('GET', '/x'),
      ),
      isA<ApiTimeoutFailure>(),
    );
  });

  test('an unreadable success body is ApiMalformedResponse', () {
    const response = ApiResponse(200, {}, 'not json');
    expect(response.jsonObject, throwsA(isA<ApiMalformedResponse>()));
    expect(response.jsonList, throwsA(isA<ApiMalformedResponse>()));
  });

  test('Retry-After accepts an HTTP date', () {
    final now = DateTime.utc(2026, 12, 6, 10);
    expect(
      ApiProblem.parseRetryAfter('Sun, 06 Dec 2026 10:00:30 GMT', now: now),
      const Duration(seconds: 30),
    );
    expect(ApiProblem.parseRetryAfter('soon'), isNull);
  });
}
