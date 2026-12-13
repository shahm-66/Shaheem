// Unit tests for the HTTP registration repository (D-A103): request shape,
// lost-response replay, typed failure mapping and secure-storage use.

import 'dart:async';
import 'dart:convert';
import 'dart:io' show SocketException;

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mobile_frontend/data/api/api_transport.dart';
import 'package:mobile_frontend/data/api/modules/captain_registration/captain_registration_api.dart';
import 'package:mobile_frontend/data/repositories/captain_registration_repository_api.dart';
import 'package:mobile_frontend/data/storage/registration_credential_store.dart';
import 'package:mobile_frontend/domain/entities/captain_registration.dart';
import 'package:mobile_frontend/domain/errors/registration_exceptions.dart';

/// In-memory [RegistrationCredentialStore] that records writes.
class MemoryStore implements RegistrationCredentialStore {
  StoredRegistration? value;
  int writes = 0;

  @override
  Future<StoredRegistration?> read() async => value;

  @override
  Future<void> write(StoredRegistration v) async {
    writes++;
    value = v;
  }

  @override
  Future<void> clear() async => value = null;
}

const details = CaptainRegistrationDetails(
  fullName: 'كابتن تجريبي',
  phoneNumber: '0791234567',
  username: 'captain.one',
  password: 'SilverLantern7319_',
);

http.Response json(int status, Object body, {Map<String, String>? headers}) =>
    http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json', ...?headers},
    );

http.Response receipt([String status = 'pending']) => json(201, {
  'requestId': '7a1c0f0e-0000-4000-8000-000000000001',
  'status': status,
  'submittedAt': '2026-12-06T09:00:00+00:00',
  'statusPath': '/api/v1/captain/registration-requests/x/status',
});

http.Response problem(int status, String code, [Map<String, Object>? errors]) =>
    json(status, {
      'type': 'urn:shahm:problem:$code',
      'status': status,
      'code': code,
      'errors': ?errors,
    });

void main() {
  late MemoryStore store;
  late List<http.Request> requests;

  CaptainRegistrationRepositoryApi repo(
    FutureOr<http.Response> Function(http.Request) handler,
  ) => CaptainRegistrationRepositoryApi(
    api: CaptainRegistrationApi(
      ShahmApiTransport(
        baseUri: Uri.parse('http://api.test'),
        client: MockClient((request) async {
          requests.add(request);
          return handler(request);
        }),
      ),
    ),
    store: store,
  );

  setUp(() {
    store = MemoryStore();
    requests = [];
  });

  test(
    'submits the four fields with an operation id and a proof header',
    () async {
      final r = repo((_) => receipt());
      final status = await r.submit(details);

      expect(status.state, CaptainRegistrationState.pending);
      final request = requests.single;
      expect(request.method, 'POST');
      expect(request.url.path, '/api/v1/captain/registration-requests');
      expect(jsonDecode(request.body), {
        'fullName': 'كابتن تجريبي',
        'phoneNumber': '0791234567',
        'username': 'captain.one',
        'password': 'SilverLantern7319_',
      });
      final op = request.headers['Idempotency-Key']!;
      expect(
        RegExp(
          r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
        ).hasMatch(op),
        isTrue,
      );
      final proof = request.headers['X-Shahm-Registration-Proof']!;
      expect(proof.length, 43);
      expect(RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(proof), isTrue);

      // Only the reference and the proof are stored; never the password.
      expect(store.value!.requestId, status.requestId);
      expect(store.value!.proof, proof);
      expect(store.value.toString(), isNot(contains(proof)));
      expect(store.value.toString(), isNot(contains(details.password)));
    },
  );

  test(
    'a retry after a lost response replays the same operation and proof',
    () async {
      var calls = 0;
      final r = repo((_) {
        calls++;
        if (calls == 1) throw const SocketException('lost');
        return receipt();
      });
      await expectLater(
        r.submit(details),
        throwsA(isA<RegistrationConnectivityException>()),
      );
      expect(store.value, isNull);
      await r.submit(details);
      expect(requests, hasLength(2));
      expect(
        requests[1].headers['Idempotency-Key'],
        requests[0].headers['Idempotency-Key'],
      );
      expect(
        requests[1].headers['X-Shahm-Registration-Proof'],
        requests[0].headers['X-Shahm-Registration-Proof'],
      );
    },
  );

  test(
    'changed details or a definitive answer start a new operation',
    () async {
      var calls = 0;
      final r = repo((_) {
        calls++;
        return switch (calls) {
          1 => problem(503, 'service_unavailable'),
          2 => problem(409, 'username_unavailable', {
            'username': ['username_unavailable'],
          }),
          _ => receipt(),
        };
      });
      await expectLater(
        r.submit(details),
        throwsA(isA<RegistrationServiceUnavailableException>()),
      );
      // Same details after a transient failure: same operation.
      await expectLater(
        r.submit(details),
        throwsA(isA<RegistrationUsernameUnavailableException>()),
      );
      expect(
        requests[1].headers['Idempotency-Key'],
        requests[0].headers['Idempotency-Key'],
      );
      // After a definitive refusal, a corrected submission is a new operation.
      const fixed = CaptainRegistrationDetails(
        fullName: 'كابتن تجريبي',
        phoneNumber: '0791234567',
        username: 'captain.two',
        password: 'SilverLantern7319_',
      );
      await r.submit(fixed);
      expect(
        requests[2].headers['Idempotency-Key'],
        isNot(requests[1].headers['Idempotency-Key']),
      );
    },
  );

  test('a changed password alone keeps the operation and proof', () async {
    // The attempt outlives the form, so it must not remember the password.
    // The server compares the bodies and answers idempotency_conflict if the
    // first request had arrived.
    var calls = 0;
    final r = repo((_) {
      calls++;
      if (calls == 1) throw const SocketException('lost');
      return problem(409, 'idempotency_conflict');
    });
    await expectLater(
      r.submit(details),
      throwsA(isA<RegistrationConnectivityException>()),
    );
    await expectLater(
      r.submit(
        const CaptainRegistrationDetails(
          fullName: 'كابتن تجريبي',
          phoneNumber: '0791234567',
          username: 'captain.one',
          password: 'BrightOrchard31_',
        ),
      ),
      throwsA(isA<RegistrationConflictException>()),
    );
    expect(
      requests[1].headers['Idempotency-Key'],
      requests[0].headers['Idempotency-Key'],
    );
  });

  group('failure mapping', () {
    Future<Object?> failureFor(http.Response response) async {
      try {
        await repo((_) => response).submit(details);
      } on RegistrationException catch (e) {
        return e;
      }
      return null;
    }

    test('validation and password policy keep the field codes', () async {
      final validation = await failureFor(
        problem(400, 'validation_failed', {
          'phoneNumber': ['phone_invalid'],
        }),
      );
      expect((validation as RegistrationValidationException).fieldErrors, {
        'phoneNumber': ['phone_invalid'],
      });
      final policy = await failureFor(
        problem(422, 'password_policy_violation', {
          'password': ['password_too_short'],
        }),
      );
      expect(
        (policy as RegistrationValidationException).fieldErrors['password'],
        ['password_too_short'],
      );
    });

    test('throttling carries Retry-After', () async {
      final throttled = await failureFor(
        json(429, {'code': 'rate_limited'}, headers: {'retry-after': '42'}),
      );
      expect(
        (throttled as RegistrationThrottledException).retryAfter,
        const Duration(seconds: 42),
      );
    });

    test('other codes map to their typed failure', () async {
      expect(
        await failureFor(problem(409, 'idempotency_conflict')),
        isA<RegistrationConflictException>(),
      );
      expect(
        await failureFor(problem(401, 'invalid_registration_proof')),
        isA<RegistrationProofInvalidException>(),
      );
      expect(
        await failureFor(problem(500, 'internal_error')),
        isA<RegistrationServiceUnavailableException>(),
      );
      expect(
        await failureFor(problem(400, 'invalid_request')),
        isA<RegistrationUnexpectedException>(),
      );
      expect(
        await failureFor(http.Response('not json', 201)),
        isA<RegistrationUnexpectedException>(),
      );
    });

    test('a timeout is a temporary failure', () async {
      final r = CaptainRegistrationRepositoryApi(
        api: CaptainRegistrationApi(
          ShahmApiTransport(
            baseUri: Uri.parse('http://api.test'),
            timeout: const Duration(milliseconds: 10),
            client: MockClient((_) => Completer<http.Response>().future),
          ),
        ),
        store: store,
      );
      await expectLater(
        r.submit(details),
        throwsA(isA<RegistrationServiceUnavailableException>()),
      );
    });
  });

  group('status', () {
    test('sends only the stored proof to the request status path', () async {
      store.value = StoredRegistration(requestId: 'req-42', proof: 'p' * 43);
      final r = repo(
        (_) => json(200, {
          'requestId': 'req-42',
          'status': 'approved',
          'submittedAt': '2026-12-06T09:00:00Z',
          'decidedAt': '2026-12-06T10:00:00Z',
        }),
      );
      final status = await r.checkStatus();
      expect(status.state, CaptainRegistrationState.approved);
      expect(status.decidedAt, DateTime.utc(2026, 12, 6, 10));
      final request = requests.single;
      expect(request.method, 'GET');
      expect(
        request.url.path,
        '/api/v1/captain/registration-requests/req-42/status',
      );
      expect(request.headers['X-Shahm-Registration-Proof'], 'p' * 43);
      expect(request.headers.containsKey('Authorization'), isFalse);
    });

    test('nothing stored → proof invalid, without a request', () async {
      final r = repo((_) => receipt());
      await expectLater(
        r.checkStatus(),
        throwsA(isA<RegistrationProofInvalidException>()),
      );
      expect(requests, isEmpty);
      expect(await r.hasStoredRequest(), isFalse);
    });

    test('clear forgets the reference and proof', () async {
      store.value = const StoredRegistration(requestId: 'r', proof: 'x');
      final r = repo((_) => receipt());
      expect(await r.hasStoredRequest(), isTrue);
      await r.clearStoredRequest();
      expect(await r.hasStoredRequest(), isFalse);
    });
  });
}
