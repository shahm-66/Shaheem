// Typed failures of Captain self-registration (D-A103).
//
// The data layer maps HTTP problem codes and transport errors to these so
// the registration and waiting screens can react to each case precisely.

/// Base type for every registration/status failure.
sealed class RegistrationException implements Exception {
  const RegistrationException();
}

/// The server refused one or more fields (`400 validation_failed` or
/// `422 password_policy_violation`). [fieldErrors] maps the server field name
/// (`fullName`, `phoneNumber`, `username`, `password`) to stable error codes
/// such as `phone_invalid` or `password_too_short`.
final class RegistrationValidationException extends RegistrationException {
  const RegistrationValidationException(this.fieldErrors);

  final Map<String, List<String>> fieldErrors;
}

/// The username is reserved by another account (`409 username_unavailable`).
final class RegistrationUsernameUnavailableException
    extends RegistrationException {
  const RegistrationUsernameUnavailableException();
}

/// Too many attempts from this network (`429 rate_limited`). [retryAfter] is
/// the server's hint, when it sent one.
final class RegistrationThrottledException extends RegistrationException {
  const RegistrationThrottledException({this.retryAfter});

  final Duration? retryAfter;
}

/// The device could not reach any server (no connection, DNS failure).
final class RegistrationConnectivityException extends RegistrationException {
  const RegistrationConnectivityException();
}

/// The SHAHM backend answered with a temporary failure (5xx, timeout,
/// `503 service_unavailable`). Retrying later is safe.
final class RegistrationServiceUnavailableException
    extends RegistrationException {
  const RegistrationServiceUnavailableException();
}

/// The stored registration proof was refused (`401
/// invalid_registration_proof`), or none is stored. The request cannot be
/// followed from this device any more.
final class RegistrationProofInvalidException extends RegistrationException {
  const RegistrationProofInvalidException();
}

/// The same submission key was already used with different details
/// (`409 idempotency_conflict`). A fresh submission is needed.
final class RegistrationConflictException extends RegistrationException {
  const RegistrationConflictException();
}

/// No backend address is configured for this build, so nothing was sent.
final class RegistrationNotConfiguredException extends RegistrationException {
  const RegistrationNotConfiguredException();
}

/// Any other refused or unreadable answer.
final class RegistrationUnexpectedException extends RegistrationException {
  const RegistrationUnexpectedException();
}
