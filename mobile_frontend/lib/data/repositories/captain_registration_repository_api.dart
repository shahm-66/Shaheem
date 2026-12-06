// HTTP implementation of Captain self-registration (D-A103).

import 'dart:async';
import 'dart:convert';
import 'dart:io' show SocketException;
import 'dart:math';

import 'package:http/http.dart' as http;
import 'package:mobile_frontend/data/storage/registration_credential_store.dart';
import 'package:mobile_frontend/domain/entities/captain_registration.dart';
import 'package:mobile_frontend/domain/errors/registration_exceptions.dart';
import 'package:mobile_frontend/domain/repositories/captain_registration_repository.dart';

/// Talks to the SHAHM backend contract (`docs/backend/API_CONTRACTS.md`):
///
/// - `POST /api/v1/captain/registration-requests` with the four fields, an
///   `Idempotency-Key` (operation id) and `X-Shahm-Registration-Proof` (a
///   32-byte secret generated here with `Random.secure`).
/// - `GET /api/v1/captain/registration-requests/{id}/status` with the proof.
///
/// The operation id and proof of an attempt are kept in memory and reused
/// while the details stay identical, so retrying after a lost response
/// replays the same request instead of creating a second one. They are
/// replaced only after a definitive answer or a change of details. After a
/// confirmed submission only the request id and proof are stored (securely);
/// the password is never stored. No session or token is ever created here.
class CaptainRegistrationRepositoryApi
    implements CaptainRegistrationRepository {
  CaptainRegistrationRepositoryApi({
    required this._baseUri,
    required this._store,
    http.Client? client,
    Random? random,
    this.timeout = const Duration(seconds: 15),
  }) : _client = client ?? http.Client(),
       _random = random ?? Random.secure();

  static const String proofHeader = 'X-Shahm-Registration-Proof';
  static const String operationHeader = 'Idempotency-Key';
  static const String _submitPath = '/api/v1/captain/registration-requests';

  final Uri _baseUri;
  final RegistrationCredentialStore _store;
  final http.Client _client;
  final Random _random;

  /// Upper bound of one request; a slower answer is a temporary failure.
  final Duration timeout;

  _Attempt? _attempt;

  @override
  Future<CaptainRegistrationStatus> submit(
    CaptainRegistrationDetails details,
  ) async {
    final attempt = _attempt?.details == details
        ? _attempt!
        : _Attempt(details, _newOperationId(), _newProof());
    _attempt = attempt;

    final response = await _send(
      () => _client.post(
        _baseUri.resolve(_submitPath),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          operationHeader: attempt.operationId,
          proofHeader: attempt.proof,
        },
        body: jsonEncode({
          'fullName': details.fullName,
          'phoneNumber': details.phoneNumber,
          'username': details.username,
          'password': details.password,
        }),
      ),
      // Transient failures keep the attempt so the retry replays it.
      onDefinitiveFailure: () => _attempt = null,
    );

    if (response.statusCode != 201) {
      _attempt = null;
      throw const RegistrationUnexpectedException();
    }
    final status = _parseStatus(response.body);
    await _store.write(
      StoredRegistration(requestId: status.requestId, proof: attempt.proof),
    );
    _attempt = null;
    return status;
  }

  @override
  Future<bool> hasStoredRequest() async => (await _store.read()) != null;

  @override
  Future<CaptainRegistrationStatus> checkStatus() async {
    final stored = await _store.read();
    if (stored == null) throw const RegistrationProofInvalidException();
    final response = await _send(
      () => _client.get(
        _baseUri.resolve(
          '$_submitPath/${Uri.encodeComponent(stored.requestId)}/status',
        ),
        headers: {'Accept': 'application/json', proofHeader: stored.proof},
      ),
    );
    if (response.statusCode != 200) {
      throw const RegistrationUnexpectedException();
    }
    return _parseStatus(response.body);
  }

  @override
  Future<void> clearStoredRequest() async {
    _attempt = null;
    await _store.clear();
  }

  /// Runs one request and maps transport errors and problem responses to
  /// typed failures. [onDefinitiveFailure] runs before a non-retryable
  /// failure is thrown. Returns the response only for 2xx answers.
  Future<http.Response> _send(
    Future<http.Response> Function() request, {
    void Function()? onDefinitiveFailure,
  }) async {
    final http.Response response;
    try {
      response = await request().timeout(timeout);
    } on TimeoutException {
      throw const RegistrationServiceUnavailableException();
    } on SocketException {
      throw const RegistrationConnectivityException();
    } on http.ClientException {
      throw const RegistrationConnectivityException();
    }
    if (response.statusCode >= 200 && response.statusCode < 300) {
      return response;
    }

    final problem = _ProblemBody.parse(response.body);
    final RegistrationException failure = switch ((
      response.statusCode,
      problem.code,
    )) {
      (400, 'validation_failed') ||
      (422, _) => RegistrationValidationException(problem.errors),
      (401, _) => const RegistrationProofInvalidException(),
      (409, 'username_unavailable') =>
        const RegistrationUsernameUnavailableException(),
      (409, 'idempotency_conflict') => const RegistrationConflictException(),
      // A concurrent duplicate still being processed: retry the same attempt.
      (409, 'concurrent_update') =>
        const RegistrationServiceUnavailableException(),
      (429, _) => RegistrationThrottledException(
        retryAfter: _retryAfter(response.headers['retry-after']),
      ),
      (final code, _) when code >= 500 =>
        const RegistrationServiceUnavailableException(),
      _ => const RegistrationUnexpectedException(),
    };
    final retryable =
        failure is RegistrationServiceUnavailableException ||
        failure is RegistrationThrottledException;
    if (!retryable) onDefinitiveFailure?.call();
    throw failure;
  }

  CaptainRegistrationStatus _parseStatus(String body) {
    try {
      final json = jsonDecode(body) as Map<String, dynamic>;
      final state = switch (json['status']) {
        'pending' => CaptainRegistrationState.pending,
        'approved' => CaptainRegistrationState.approved,
        'rejected' => CaptainRegistrationState.rejected,
        _ => throw const FormatException('status'),
      };
      final decided = json['decidedAt'];
      return CaptainRegistrationStatus(
        requestId: json['requestId'] as String,
        state: state,
        submittedAt: DateTime.parse(json['submittedAt'] as String),
        decidedAt: decided is String ? DateTime.parse(decided) : null,
      );
    } on Object {
      throw const RegistrationUnexpectedException();
    }
  }

  static Duration? _retryAfter(String? header) {
    final seconds = int.tryParse(header ?? '');
    return seconds == null || seconds < 0 ? null : Duration(seconds: seconds);
  }

  /// 32 random bytes as unpadded base64url (43 characters).
  String _newProof() {
    final bytes = List<int>.generate(32, (_) => _random.nextInt(256));
    return base64Url.encode(bytes).replaceAll('=', '');
  }

  /// A random (version 4) UUID.
  String _newOperationId() {
    final b = List<int>.generate(16, (_) => _random.nextInt(256));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    String hex(int from, int to) => b
        .sublist(from, to)
        .map((v) => v.toRadixString(16).padLeft(2, '0'))
        .join();
    return '${hex(0, 4)}-${hex(4, 6)}-${hex(6, 8)}-${hex(8, 10)}-${hex(10, 16)}';
  }
}

/// One in-flight submission: the details plus the operation id and proof
/// that a retry must repeat.
class _Attempt {
  _Attempt(this.details, this.operationId, this.proof);

  final CaptainRegistrationDetails details;
  final String operationId;
  final String proof;
}

/// The fields of an RFC 9457 problem body the client uses.
class _ProblemBody {
  const _ProblemBody(this.code, this.errors);

  final String? code;
  final Map<String, List<String>> errors;

  static _ProblemBody parse(String body) {
    try {
      final json = jsonDecode(body);
      if (json is! Map<String, dynamic>) return const _ProblemBody(null, {});
      final errors = <String, List<String>>{};
      final raw = json['errors'];
      if (raw is Map<String, dynamic>) {
        raw.forEach((field, codes) {
          if (codes is List) errors[field] = codes.whereType<String>().toList();
        });
      }
      final code = json['code'];
      return _ProblemBody(code is String ? code : null, errors);
    } on Object {
      return const _ProblemBody(null, {});
    }
  }
}
