part of 'registration_status_cubit.dart';

/// Why a status check failed (the request itself is unaffected).
enum RegistrationStatusIssue {
  connectivity,
  serviceUnavailable,
  throttled,
  notConfigured,
  unexpected,
}

/// What the waiting screen shows.
@immutable
sealed class RegistrationStatusState {
  const RegistrationStatusState();
}

/// The first check is running; no status is known yet.
final class RegistrationStatusLoading extends RegistrationStatusState {
  const RegistrationStatusLoading();
}

/// The server reported [status]. [isRefreshing] marks a later check in
/// progress; [refreshFailure] is the last refresh's failure (the shown
/// status is still the last confirmed one).
final class RegistrationStatusReady extends RegistrationStatusState {
  const RegistrationStatusReady(
    this.status, {
    this.isRefreshing = false,
    this.refreshFailure,
  });

  final CaptainRegistrationStatus status;
  final bool isRefreshing;
  final RegistrationStatusIssue? refreshFailure;

  RegistrationStatusReady copyWith({
    bool? isRefreshing,
    RegistrationStatusIssue? Function()? refreshFailure,
  }) => RegistrationStatusReady(
    status,
    isRefreshing: isRefreshing ?? this.isRefreshing,
    refreshFailure: refreshFailure != null
        ? refreshFailure()
        : this.refreshFailure,
  );

  @override
  bool operator ==(Object other) =>
      other is RegistrationStatusReady &&
      other.status == status &&
      other.isRefreshing == isRefreshing &&
      other.refreshFailure == refreshFailure;

  @override
  int get hashCode => Object.hash(status, isRefreshing, refreshFailure);
}

/// No status could be read yet; Retry is offered.
final class RegistrationStatusUnavailable extends RegistrationStatusState {
  const RegistrationStatusUnavailable(this.issue);

  final RegistrationStatusIssue issue;

  @override
  bool operator ==(Object other) =>
      other is RegistrationStatusUnavailable && other.issue == issue;

  @override
  int get hashCode => issue.hashCode;
}

/// Nothing stored, or the server refused the stored proof: this device can
/// no longer follow the request (documented recovery limitation).
final class RegistrationStatusUntracked extends RegistrationStatusState {
  const RegistrationStatusUntracked();
}
