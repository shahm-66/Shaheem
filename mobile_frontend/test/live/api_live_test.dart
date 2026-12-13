// Opt-in end-to-end check of the Flutter data layer against a running
// local SHAHM API and PostgreSQL (never a hosted environment).
//
// Skipped unless SHAHM_LIVE_API is set, so `flutter test` stays offline:
//
//   SHAHM_LIVE_API=http://localhost:5147 \
//   SHAHM_LIVE_ADMIN_USER=<synthetic admin> \
//   SHAHM_LIVE_ADMIN_PASSWORD_FILE=<file with that password> \
//   flutter test test/live/api_live_test.dart
//
// The Admin decision is made with a plain `admin_web` call (Origin header
// set, as a browser would), because the Admin review UI is the React
// portal. Every account is synthetic; nothing is printed.

import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:mobile_frontend/data/api/api_config.dart';
import 'package:mobile_frontend/data/api/api_transport.dart';
import 'package:mobile_frontend/data/api/captain_api_session.dart';
import 'package:mobile_frontend/data/api/modules/auth/auth_api.dart';
import 'package:mobile_frontend/data/api/modules/captain_profile/captain_profile_api.dart';
import 'package:mobile_frontend/data/api/modules/captain_registration/captain_registration_api.dart';
import 'package:mobile_frontend/data/repositories/auth_repository_api.dart';
import 'package:mobile_frontend/data/repositories/captain_account_repository_api.dart';
import 'package:mobile_frontend/data/repositories/captain_registration_repository_api.dart';
import 'package:mobile_frontend/data/storage/registration_credential_store.dart';
import 'package:mobile_frontend/domain/entities/captain_registration.dart';
import 'package:mobile_frontend/domain/errors/auth_exceptions.dart';
import 'package:mobile_frontend/domain/errors/registration_exceptions.dart';

import '../api_test_support.dart';

/// In-memory registration proof store (the device's secure storage).
class _MemoryRegistrationStore implements RegistrationCredentialStore {
  StoredRegistration? value;

  @override
  Future<StoredRegistration?> read() async => value;

  @override
  Future<void> write(StoredRegistration v) async => value = v;

  @override
  Future<void> clear() async => value = null;
}

void main() {
  final env = Platform.environment;
  final base = ApiConfig.parseBaseUri(env['SHAHM_LIVE_API'] ?? '');
  final skip = base == null ? 'SHAHM_LIVE_API not set' : null;

  final random = Random.secure();
  String token(int n) => List.generate(
    n,
    (_) => 'abcdefghjkmnpqrstuvwxyz23456789'[random.nextInt(31)],
  ).join();
  // Synthetic, and valid under the D-P53 rules.
  final captainPassword = 'L7_${token(20)}';
  final suffix = token(6);

  late ShahmApiTransport transport;

  /// An `admin_web` access token (browser-style Origin; the refresh cookie
  /// is not needed for these two calls).
  Future<String> adminToken() async {
    final password = File(
      env['SHAHM_LIVE_ADMIN_PASSWORD_FILE']!,
    ).readAsStringSync().trim();
    final response = await http.post(
      ApiConfig.endpoint(base!, '/auth/login'),
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'http://localhost:5173',
      },
      body: jsonEncode({
        'username': env['SHAHM_LIVE_ADMIN_USER'],
        'password': password,
        'clientType': 'admin_web',
      }),
    );
    expect(response.statusCode, 200);
    return (jsonDecode(response.body) as Map<String, dynamic>)['accessToken']
        as String;
  }

  Future<http.Response> decide(
    String admin,
    String requestId,
    String decision,
    String key,
  ) => http.post(
    ApiConfig.endpoint(
      base!,
      '/admin/captain-registration-requests/$requestId/$decision',
    ),
    headers: {
      'Authorization': 'Bearer $admin',
      'Idempotency-Key': key,
      'Origin': 'http://localhost:5173',
    },
  );

  String uuid() {
    final b = List<int>.generate(16, (_) => random.nextInt(256));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    final h = b.map((v) => v.toRadixString(16).padLeft(2, '0')).join();
    return '${h.substring(0, 8)}-${h.substring(8, 12)}-${h.substring(12, 16)}-${h.substring(16, 20)}-${h.substring(20)}';
  }

  setUp(() => transport = ShahmApiTransport(baseUri: base!));

  test(
    'register → pending → approve → approved → Captain signs in, restores, reads rating, signs out',
    () async {
      final proofs = _MemoryRegistrationStore();
      final registration = CaptainRegistrationRepositoryApi(
        api: CaptainRegistrationApi(transport),
        store: proofs,
      );
      final details = CaptainRegistrationDetails(
        fullName: 'كابتن حي تجريبي',
        phoneNumber: '0791234567',
        username: 'live_a_$suffix',
        password: captainPassword,
      );

      // Validation errors come back per field and keep nothing.
      await expectLater(
        registration.submit(
          CaptainRegistrationDetails(
            fullName: ' ',
            phoneNumber: '12',
            username: 'live_bad_$suffix',
            password: captainPassword,
          ),
        ),
        throwsA(
          isA<RegistrationValidationException>().having(
            (e) => e.fieldErrors.keys,
            'fields',
            containsAll(['fullName', 'phoneNumber']),
          ),
        ),
      );
      expect(proofs.value, isNull);

      final submitted = await registration.submit(details);
      expect(submitted.state, CaptainRegistrationState.pending);
      expect(proofs.value?.requestId, submitted.requestId);
      expect(
        (await registration.checkStatus()).state,
        CaptainRegistrationState.pending,
      );

      // A second applicant with the same username is refused.
      final other = CaptainRegistrationRepositoryApi(
        api: CaptainRegistrationApi(transport),
        store: _MemoryRegistrationStore(),
      );
      await expectLater(
        other.submit(details),
        throwsA(isA<RegistrationUsernameUnavailableException>()),
      );

      // A pending applicant has no session.
      final pendingAuth = _auth(transport, MemorySessionStore());
      await expectLater(
        pendingAuth.signIn(
          username: details.username,
          password: captainPassword,
        ),
        throwsA(isA<InvalidCredentialsException>()),
      );

      final admin = await adminToken();
      final key = uuid();
      expect(
        (await decide(admin, submitted.requestId, 'approve', key)).statusCode,
        200,
      );
      final replay = await decide(admin, submitted.requestId, 'approve', key);
      expect(replay.statusCode, 200);
      expect(replay.headers['idempotent-replayed'], 'true');
      expect(
        (await registration.checkStatus()).state,
        CaptainRegistrationState.approved,
      );

      // The approved Captain signs in through the real repository.
      final store = MemorySessionStore();
      final auth = _auth(transport, store);
      await auth.signIn(username: details.username, password: captainPassword);
      final user = await auth.getCurrentUser();
      expect(user.displayName, 'كابتن حي تجريبي');
      expect(store.value, isNotNull);

      // "App restart": a new repository restores the session from the stored refresh token.
      final restarted = _auth(transport, store);
      expect(await restarted.hasStoredSession(), isTrue);
      await restarted.validateSession();
      expect((await restarted.getCurrentUser()).id, user.id);
      expect(
        (await restarted.getCurrentUser()).id,
        user.id,
      ); // via GET /auth/me

      final session = CaptainApiSession(
        authApi: AuthApi(transport),
        store: store,
      );
      final rating = await CaptainAccountRepositoryApi(
        CaptainProfileApi(transport, session),
      ).getRating();
      expect(rating.isRated, isFalse); // a new Captain is not rated yet

      // Sign-out revokes the server session: the old refresh token is refused afterwards.
      final usedRefresh = store.value!;
      await restarted.clearSession();
      expect(store.value, isNull);
      final again = _auth(transport, MemorySessionStore(usedRefresh));
      await expectLater(
        again.validateSession(),
        throwsA(isA<SessionInvalidException>()),
      );
    },
    skip: skip,
  );

  test(
    'reject → rejected; the applicant still cannot sign in; a second decision is refused',
    () async {
      final proofs = _MemoryRegistrationStore();
      final registration = CaptainRegistrationRepositoryApi(
        api: CaptainRegistrationApi(transport),
        store: proofs,
      );
      final submitted = await registration.submit(
        CaptainRegistrationDetails(
          fullName: 'كابتن مرفوض تجريبي',
          phoneNumber: '0781234567',
          username: 'live_b_$suffix',
          password: captainPassword,
        ),
      );
      final admin = await adminToken();
      expect(
        (await decide(admin, submitted.requestId, 'reject', uuid())).statusCode,
        200,
      );
      expect(
        (await registration.checkStatus()).state,
        CaptainRegistrationState.rejected,
      );
      final late = await decide(admin, submitted.requestId, 'approve', uuid());
      expect(late.statusCode, 409);
      expect(jsonDecode(late.body)['code'], 'registration_already_decided');
      await expectLater(
        _auth(
          transport,
          MemorySessionStore(),
        ).signIn(username: 'live_b_$suffix', password: captainPassword),
        throwsA(isA<InvalidCredentialsException>()),
      );
      // A wrong proof is the registration flow's own 401.
      proofs.value = StoredRegistration(
        requestId: submitted.requestId,
        proof: 'x' * 43,
      );
      await expectLater(
        registration.checkStatus(),
        throwsA(isA<RegistrationProofInvalidException>()),
      );
    },
    skip: skip,
  );
}

AuthRepositoryApi _auth(ShahmApiTransport transport, MemorySessionStore store) {
  final authApi = AuthApi(transport);
  return AuthRepositoryApi(
    session: CaptainApiSession(authApi: authApi, store: store),
    authApi: authApi,
  );
}
