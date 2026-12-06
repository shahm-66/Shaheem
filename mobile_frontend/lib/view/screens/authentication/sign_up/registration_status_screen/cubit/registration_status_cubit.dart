// State management for the registration waiting screen (D-A103).

import 'package:flutter/foundation.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:mobile_frontend/domain/entities/captain_registration.dart';
import 'package:mobile_frontend/domain/errors/registration_exceptions.dart';
import 'package:mobile_frontend/domain/use_cases/captain_registration.dart';

part 'registration_status_state.dart';

/// Reads the applicant's own request status from the backend.
///
/// Feature-scoped (created by the `/registration-status` route). Checks run
/// only on explicit triggers — opening the screen, «تحديث الحالة», and the
/// app returning to the foreground — and concurrent triggers share one
/// request ([refresh] is coalesced). A failed refresh never discards a known
/// status. A refused or missing proof means this device can no longer
/// follow the request: the stored reference is cleared and
/// [RegistrationStatusUntracked] is shown. Nothing here signs anyone in;
/// approval offers the normal sign-in screen.
class RegistrationStatusCubit extends Cubit<RegistrationStatusState> {
  RegistrationStatusCubit(this._check, this._clear)
    : super(const RegistrationStatusLoading());

  final CheckCaptainRegistrationStatus _check;
  final ClearCaptainRegistration _clear;

  Future<void>? _inFlight;

  /// One status check; joins the running one if any.
  Future<void> refresh() => _inFlight ??= _run().whenComplete(() {
    _inFlight = null;
  });

  Future<void> _run() async {
    final current = state;
    if (current is RegistrationStatusReady) {
      emit(current.copyWith(isRefreshing: true, refreshFailure: () => null));
    } else {
      emit(const RegistrationStatusLoading());
    }
    try {
      final status = await _check();
      if (isClosed) return;
      emit(RegistrationStatusReady(status));
    } on RegistrationProofInvalidException {
      await _forget();
      if (isClosed) return;
      emit(const RegistrationStatusUntracked());
    } on Object catch (e) {
      if (isClosed) return;
      final issue = switch (e) {
        RegistrationConnectivityException() =>
          RegistrationStatusIssue.connectivity,
        RegistrationThrottledException() => RegistrationStatusIssue.throttled,
        RegistrationNotConfiguredException() =>
          RegistrationStatusIssue.notConfigured,
        RegistrationServiceUnavailableException() =>
          RegistrationStatusIssue.serviceUnavailable,
        _ => RegistrationStatusIssue.unexpected,
      };
      final known = state;
      emit(
        known is RegistrationStatusReady
            ? known.copyWith(isRefreshing: false, refreshFailure: () => issue)
            : RegistrationStatusUnavailable(issue),
      );
    }
  }

  /// Forgets the stored request after the applicant acknowledged a terminal
  /// outcome (approved → sign in, rejected or untracked → back to Login),
  /// so the next launch opens Login. Storage errors are ignored.
  Future<void> acknowledge() => _forget();

  Future<void> _forget() async {
    try {
      await _clear();
    } on Object {
      // The waiting screen re-checks on the next launch; nothing else to do.
    }
  }
}
