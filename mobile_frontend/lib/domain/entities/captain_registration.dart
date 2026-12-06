// Captain self-registration (D-A103): the submitted details and the
// server-reported review status.

/// The four agreed registration fields, already normalized by the form
/// (trimmed name, Latin-digit phone, canonical username). The password is
/// kept exactly as typed and is never stored on the device.
class CaptainRegistrationDetails {
  const CaptainRegistrationDetails({
    required this.fullName,
    required this.phoneNumber,
    required this.username,
    required this.password,
  });

  final String fullName;
  final String phoneNumber;
  final String username;
  final String password;

  @override
  bool operator ==(Object other) =>
      other is CaptainRegistrationDetails &&
      other.fullName == fullName &&
      other.phoneNumber == phoneNumber &&
      other.username == username &&
      other.password == password;

  @override
  int get hashCode => Object.hash(fullName, phoneNumber, username, password);

  /// Never prints the password.
  @override
  String toString() =>
      'CaptainRegistrationDetails(username: $username, phone: $phoneNumber)';
}

/// The review state reported by the backend. `approved` and `rejected` are
/// terminal.
enum CaptainRegistrationState { pending, approved, rejected }

/// One status reading of the applicant's own request.
class CaptainRegistrationStatus {
  const CaptainRegistrationStatus({
    required this.requestId,
    required this.state,
    required this.submittedAt,
    this.decidedAt,
  });

  /// Opaque server reference of the request.
  final String requestId;
  final CaptainRegistrationState state;

  /// Server time of the submission.
  final DateTime submittedAt;

  /// Server time of the decision; null while pending.
  final DateTime? decidedAt;

  @override
  bool operator ==(Object other) =>
      other is CaptainRegistrationStatus &&
      other.requestId == requestId &&
      other.state == state &&
      other.submittedAt == submittedAt &&
      other.decidedAt == decidedAt;

  @override
  int get hashCode => Object.hash(requestId, state, submittedAt, decidedAt);
}
