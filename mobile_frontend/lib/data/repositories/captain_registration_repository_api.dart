// HTTP implementation of Captain self-registration (D-A103) over the shared
// API layer.

import 'dart:convert';
import 'dart:math';

import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/idempotency_key.dart';
import 'package:mobile_frontend/data/api/modules/captain_registration/captain_registration_api.dart';
import 'package:mobile_frontend/data/storage/registration_credential_store.dart';
import 'package:mobile_frontend/domain/entities/captain_registration.dart';
import 'package:mobile_frontend/domain/errors/registration_exceptions.dart';
import 'package:mobile_frontend/domain/repositories/captain_registration_repository.dart';

/// Registration repository over [CaptainRegistrationApi]
/// (`docs/backend/API_CONTRACTS.md`, R3):
///
/// - the submission carries the four fields, an `Idempotency-Key`
///   (operation id) and `X-Shahm-Registration-Proof` (a 32-byte secret
///   generated here with `Random.secure`);
/// - the status read sends only the stored proof.
///
/// The operation id and proof of an attempt are kept in memory and reused
/// while the name, phone and username stay the same, so retrying after a
/// lost response replays the same request instead of creating a second one.
/// They are replaced only after a definitive answer or a change of those
/// details. The attempt never keeps the password: this object outlives the
/// form. If only the password changed, the server compares the request and
/// answers `idempotency_conflict` when the first one had arrived. After a
/// confirmed submission only the request id and proof are stored (securely). No session or token is ever created here.
class CaptainRegistrationRepositoryApi
    implements CaptainRegistrationRepository {
  CaptainRegistrationRepositoryApi({
    required this._api,
    required this._store,
    Random? random,
  }) : _random = random ?? Random.secure();

  final CaptainRegistrationApi _api;
  final RegistrationCredentialStore _store;
  final Random _random;

  _Attempt? _attempt;

  @override
  Future<CaptainRegistrationStatus> submit(
    CaptainRegistrationDetails details,
  ) async {
    final applicant = (details.fullName, details.phoneNumber, details.username);
    final attempt = _attempt?.applicant == applicant
        ? _attempt!
        : _Attempt(applicant, newIdempotencyKey(_random), _newProof());
    _attempt = attempt;

    final CaptainRegistrationStatusDto receipt;
    try {
      receipt = await _api.submit(
        fullName: details.fullName,
        phoneNumber: details.phoneNumber,
        username: details.username,
        password: details.password,
        operationId: attempt.operationId,
        proof: attempt.proof,
      );
    } on ApiFailure catch (failure) {
      final mapped = _map(failure);
      // Transient failures keep the attempt so the retry replays it. An
      // unreadable success also keeps it: the request may exist, and a
      // replay with the same key returns its receipt.
      if (!_isRetryable(mapped) && failure is! ApiMalformedResponse) {
        _attempt = null;
      }
      throw mapped;
    }
    final status = _toStatus(receipt);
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
    try {
      return _toStatus(
        await _api.status(requestId: stored.requestId, proof: stored.proof),
      );
    } on ApiFailure catch (failure) {
      throw _map(failure);
    }
  }

  @override
  Future<void> clearStoredRequest() async {
    _attempt = null;
    await _store.clear();
  }

  /// Shared API failures → the registration flow's typed failures. Stable
  /// codes decide; the status is the fallback.
  RegistrationException _map(ApiFailure failure) => switch (failure) {
    ApiConnectivityFailure() => const RegistrationConnectivityException(),
    ApiTimeoutFailure() => const RegistrationServiceUnavailableException(),
    ApiMalformedResponse() ||
    ApiSessionSuperseded() ||
    ApiSessionExpired() => const RegistrationUnexpectedException(),
    ApiProblem() => switch ((failure.status, failure.code)) {
      (400, 'validation_failed') ||
      (422, _) => RegistrationValidationException(failure.fieldErrors),
      // `401 invalid_registration_proof` belongs to this flow only.
      (401, _) => const RegistrationProofInvalidException(),
      (409, 'username_unavailable') =>
        const RegistrationUsernameUnavailableException(),
      (409, 'idempotency_conflict') => const RegistrationConflictException(),
      // A concurrent duplicate still being processed: retry the same attempt.
      (409, 'concurrent_update') =>
        const RegistrationServiceUnavailableException(),
      (429, _) => RegistrationThrottledException(
        retryAfter: failure.retryAfter,
      ),
      // An environment gate, not an answer about the request: retryable.
      (403, 'team_access_denied') =>
        const RegistrationServiceUnavailableException(),
      (final status, _) when status >= 500 =>
        const RegistrationServiceUnavailableException(),
      _ => const RegistrationUnexpectedException(),
    },
  };

  static bool _isRetryable(RegistrationException failure) =>
      failure is RegistrationServiceUnavailableException ||
      failure is RegistrationThrottledException ||
      failure is RegistrationConnectivityException;

  static CaptainRegistrationStatus _toStatus(
    CaptainRegistrationStatusDto dto,
  ) => CaptainRegistrationStatus(
    requestId: dto.requestId,
    state: switch (dto.status) {
      'approved' => CaptainRegistrationState.approved,
      'rejected' => CaptainRegistrationState.rejected,
      _ => CaptainRegistrationState.pending,
    },
    submittedAt: dto.submittedAt,
    decidedAt: dto.decidedAt,
  );

  /// 32 random bytes as unpadded base64url (43 characters).
  String _newProof() {
    final bytes = List<int>.generate(32, (_) => _random.nextInt(256));
    return base64Url.encode(bytes).replaceAll('=', '');
  }
}

/// One in-flight submission: who it is for (name, phone, username; never the
/// password) plus the operation id and proof that a retry must repeat.
class _Attempt {
  _Attempt(this.applicant, this.operationId, this.proof);

  final (String, String, String) applicant;
  final String operationId;
  final String proof;
}
