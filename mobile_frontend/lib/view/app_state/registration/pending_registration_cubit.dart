// Startup lookup: does this device hold an outstanding Captain registration?

import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:mobile_frontend/domain/use_cases/captain_registration.dart';

/// Whether a stored registration reference exists (D-A103).
sealed class PendingRegistrationState {
  const PendingRegistrationState();
}

/// Not looked up yet; the startup redirect waits on Splash.
final class PendingRegistrationUnknown extends PendingRegistrationState {
  const PendingRegistrationUnknown();
}

/// Nothing stored (or unreadable): startup continues to Login.
final class PendingRegistrationNone extends PendingRegistrationState {
  const PendingRegistrationNone();
}

/// A request reference and proof are stored: startup opens the waiting
/// screen instead of Login.
final class PendingRegistrationOutstanding extends PendingRegistrationState {
  const PendingRegistrationOutstanding();
}

/// App-level, one instance created in `MainApp`. It answers one question
/// once per launch, for the startup redirect only (`resolveRedirect`). It
/// never authenticates anyone and holds no proof: the waiting screen reads
/// and checks the stored request through its own Cubit.
class PendingRegistrationCubit extends Cubit<PendingRegistrationState> {
  PendingRegistrationCubit(this._hasStoredRegistration)
    : super(const PendingRegistrationUnknown());

  final HasStoredCaptainRegistration _hasStoredRegistration;

  /// Reads the secure store once. Any failure counts as "nothing stored",
  /// so a storage problem can never block startup.
  Future<void> start() async {
    if (state is! PendingRegistrationUnknown) return;
    bool stored;
    try {
      stored = await _hasStoredRegistration();
    } on Object {
      stored = false;
    }
    if (isClosed) return;
    emit(
      stored
          ? const PendingRegistrationOutstanding()
          : const PendingRegistrationNone(),
    );
  }
}
