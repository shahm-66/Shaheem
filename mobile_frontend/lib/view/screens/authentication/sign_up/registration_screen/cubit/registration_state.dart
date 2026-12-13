part of 'registration_cubit.dart';

/// Why one registration field is invalid: a local check or a server code
/// (`docs/backend/API_CONTRACTS.md`, Captain registration error matrix).
enum RegistrationFieldError {
  required,
  fullNameTooLong,
  phoneInvalid,
  usernameLength,
  usernameFormat,
  usernameTaken,
  passwordTooShort,
  passwordTooLong,
  passwordMissingUppercase,
  passwordMissingLowercase,
  passwordMissingDigit,
  passwordMissingUnderscore,
  passwordInvalidCharacter,
  passwordTooCommon,
  passwordContainsUsername,

  /// A server code this client does not know yet.
  invalid,
}

/// A failure shown as a message (not tied to one field).
enum RegistrationFailure {
  throttled,
  connectivity,
  serviceUnavailable,
  conflict,
  notConfigured,
  unexpected,
}

/// Where the submission stands.
enum RegistrationSubmitStatus { editing, submitting, submitted }

/// Registration form state. The password is deliberately not part of it
/// (kept privately by the Cubit), so it never appears in state logs.
@immutable
class RegistrationState {
  const RegistrationState({
    this.fullName = '',
    this.phoneNumber = '',
    this.username = '',
    this.fullNameError,
    this.phoneError,
    this.usernameError,
    this.passwordErrors = const [],
    this.status = RegistrationSubmitStatus.editing,
    this.failure,
    this.failureCount = 0,
  });

  final String fullName;
  final String phoneNumber;
  final String username;
  final RegistrationFieldError? fullNameError;
  final RegistrationFieldError? phoneError;
  final RegistrationFieldError? usernameError;

  /// Every password rule that failed, so the applicant fixes them together.
  /// Codes only, never the value.
  final List<RegistrationFieldError> passwordErrors;
  final RegistrationSubmitStatus status;

  /// The last message-level failure; [failureCount] grows with each one so
  /// the same failure twice still shows twice.
  final RegistrationFailure? failure;
  final int failureCount;

  bool get isSubmitting => status == RegistrationSubmitStatus.submitting;

  RegistrationState copyWith({
    String? fullName,
    String? phoneNumber,
    String? username,
    RegistrationFieldError? Function()? fullNameError,
    RegistrationFieldError? Function()? phoneError,
    RegistrationFieldError? Function()? usernameError,
    List<RegistrationFieldError>? passwordErrors,
    RegistrationSubmitStatus? status,
    RegistrationFailure? Function()? failure,
    int? failureCount,
  }) => RegistrationState(
    fullName: fullName ?? this.fullName,
    phoneNumber: phoneNumber ?? this.phoneNumber,
    username: username ?? this.username,
    fullNameError: fullNameError != null ? fullNameError() : this.fullNameError,
    phoneError: phoneError != null ? phoneError() : this.phoneError,
    usernameError: usernameError != null ? usernameError() : this.usernameError,
    passwordErrors: passwordErrors ?? this.passwordErrors,
    status: status ?? this.status,
    failure: failure != null ? failure() : this.failure,
    failureCount: failureCount ?? this.failureCount,
  );
}
