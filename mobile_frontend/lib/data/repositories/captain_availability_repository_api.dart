// CaptainAvailabilityRepository over `GET|PUT /captain/availability`
// (Slice C1, D-A117).

import 'dart:math';

import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/idempotency_key.dart';
import 'package:mobile_frontend/data/api/modules/captain_tracking/captain_tracking_api.dart';
import 'package:mobile_frontend/domain/entities/captain_availability.dart';
import 'package:mobile_frontend/domain/errors/availability_exceptions.dart';
import 'package:mobile_frontend/domain/repositories/captain_availability_repository.dart';
import 'package:mobile_frontend/domain/repositories/captain_location_reporter.dart';

/// The server's availability, passed through unchanged:
///
/// - a change is a business command with an `Idempotency-Key` kept for the
///   same requested value while the outcome is unknown, so a retry replays
///   it (D-A56);
/// - a refusal (`4xx`) → [AvailabilityRejectedException]; no answer →
///   [AvailabilityNetworkUnavailableException]; anything else →
///   [AvailabilityServiceUnavailableException];
/// - every confirmed answer is handed to [CaptainLocationReporter], which
///   reports foreground fixes only while the **server** says Available
///   (the server needs a fresh fix before any offer, D-A117).
class CaptainAvailabilityRepositoryApi
    implements CaptainAvailabilityRepository {
  CaptainAvailabilityRepositoryApi(
    this._api, {
    required CaptainLocationReporter locationReporter,
    Random? random,
  }) : _reporter = locationReporter,
       _attempts = IdempotentAttempts<bool>(random ?? Random.secure());

  final CaptainTrackingApi _api;
  final CaptainLocationReporter _reporter;
  final IdempotentAttempts<bool> _attempts;

  @override
  Future<CaptainAvailability> getAvailability() async {
    try {
      return _confirmed((await _api.getAvailability()).isAvailable);
    } on ApiConnectivityFailure {
      throw const AvailabilityNetworkUnavailableException();
    } on ApiFailure {
      throw const AvailabilityServiceUnavailableException();
    }
  }

  @override
  Future<CaptainAvailability> setAvailability(
    CaptainAvailability requested,
  ) async {
    final available = requested == CaptainAvailability.available;
    final key = _attempts.keyFor(available);
    try {
      final dto = await _api.setAvailability(
        isAvailable: available,
        idempotencyKey: key,
      );
      _attempts.settle();
      return _confirmed(dto.isAvailable);
    } on ApiFailure catch (failure) {
      if (!isOutcomeUnknown(failure)) _attempts.settle();
      throw switch (failure) {
        ApiConnectivityFailure() =>
          const AvailabilityNetworkUnavailableException(),
        // 409 concurrent_update / idempotency_conflict: nothing was applied
        // under this attempt; the captain may simply try again.
        ApiProblem(status: 409) =>
          const AvailabilityServiceUnavailableException(),
        ApiProblem(:final status) when status >= 400 && status < 500 =>
          const AvailabilityRejectedException(),
        _ => const AvailabilityServiceUnavailableException(),
      };
    }
  }

  /// Maps the server flag and tells the reporter (start or stop).
  CaptainAvailability _confirmed(bool isAvailable) {
    _reporter.availabilityConfirmed(isAvailable: isAvailable);
    return isAvailable
        ? CaptainAvailability.available
        : CaptainAvailability.unavailable;
  }
}
