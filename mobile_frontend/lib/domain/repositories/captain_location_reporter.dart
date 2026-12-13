// Contract for sending the captain's device location while Available.

/// Sends foreground location fixes to the server while the server reports
/// the captain as Available (local coordinated trial, D-A117). The server
/// alone judges freshness and accuracy for offers; this port only keeps
/// sending.
///
/// Implementations must never send a fix while the last confirmed state is
/// unavailable, never log coordinates, and stop when the session ends.
abstract interface class CaptainLocationReporter {
  /// Called with every availability the server confirmed: `true` starts (or
  /// keeps) reporting, `false` stops it.
  void availabilityConfirmed({required bool isAvailable});

  /// Stops reporting (sign-out or app shutdown).
  void stop();
}
