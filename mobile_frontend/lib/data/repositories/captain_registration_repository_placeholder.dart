// CaptainRegistrationRepository used when no backend address is configured.

import 'package:mobile_frontend/domain/entities/captain_registration.dart';
import 'package:mobile_frontend/domain/errors/registration_exceptions.dart';
import 'package:mobile_frontend/domain/repositories/captain_registration_repository.dart';

/// Reports "not configured" for every call: nothing is sent, stored or
/// claimed, so the app never shows a registration as received unless a real
/// backend confirmed it.
class CaptainRegistrationRepositoryPlaceholder
    implements CaptainRegistrationRepository {
  const CaptainRegistrationRepositoryPlaceholder();

  @override
  Future<CaptainRegistrationStatus> submit(
    CaptainRegistrationDetails details,
  ) async => throw const RegistrationNotConfiguredException();

  @override
  Future<bool> hasStoredRequest() async => false;

  @override
  Future<CaptainRegistrationStatus> checkStatus() async =>
      throw const RegistrationNotConfiguredException();

  @override
  Future<void> clearStoredRequest() async {}
}
