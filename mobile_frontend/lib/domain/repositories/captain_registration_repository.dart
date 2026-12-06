// Contract for Captain self-registration and the applicant's status channel.

import 'package:mobile_frontend/domain/entities/captain_registration.dart';

/// Captain self-registration and its review status (D-A103).
///
/// Implementations own the transport, the registration-scoped proof and its
/// secure storage. Every method throws a `RegistrationException` subtype on
/// failure. Nothing here creates a sign-in session: after approval the
/// Captain signs in through the normal login.
abstract interface class CaptainRegistrationRepository {
  /// Sends one registration. A retry with identical [details] in the same
  /// app run reuses the same operation id and proof, so a lost response can
  /// never create a second request. On success the request reference and
  /// proof are stored securely and the first status (normally pending) is
  /// returned.
  Future<CaptainRegistrationStatus> submit(CaptainRegistrationDetails details);

  /// Whether this device holds the reference and proof of a request.
  Future<bool> hasStoredRequest();

  /// Reads the stored request's current status from the backend.
  /// Throws `RegistrationProofInvalidException` when nothing is stored or
  /// the server refuses the proof.
  Future<CaptainRegistrationStatus> checkStatus();

  /// Forgets the stored request reference and proof (after a terminal
  /// outcome was acknowledged, or when the proof is no longer valid).
  Future<void> clearStoredRequest();
}
