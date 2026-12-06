// Use cases of Captain self-registration (D-A103).

import 'package:mobile_frontend/domain/entities/captain_registration.dart';
import 'package:mobile_frontend/domain/repositories/captain_registration_repository.dart';

/// Submits a registration; returns the first status (normally pending).
class SubmitCaptainRegistration {
  const SubmitCaptainRegistration(this._repository);

  final CaptainRegistrationRepository _repository;

  Future<CaptainRegistrationStatus> call(CaptainRegistrationDetails details) =>
      _repository.submit(details);
}

/// Reads the stored request's current status.
class CheckCaptainRegistrationStatus {
  const CheckCaptainRegistrationStatus(this._repository);

  final CaptainRegistrationRepository _repository;

  Future<CaptainRegistrationStatus> call() => _repository.checkStatus();
}

/// Whether the device holds an outstanding request to resume at startup.
class HasStoredCaptainRegistration {
  const HasStoredCaptainRegistration(this._repository);

  final CaptainRegistrationRepository _repository;

  Future<bool> call() => _repository.hasStoredRequest();
}

/// Forgets the stored request (terminal outcome acknowledged or proof lost).
class ClearCaptainRegistration {
  const ClearCaptainRegistration(this._repository);

  final CaptainRegistrationRepository _repository;

  Future<void> call() => _repository.clearStoredRequest();
}
