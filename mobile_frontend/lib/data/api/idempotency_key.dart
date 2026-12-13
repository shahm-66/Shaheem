// Idempotency keys for business commands (D-A56).

import 'dart:math';

import 'package:mobile_frontend/data/api/api_failure.dart';

/// The request header that carries a command's idempotency key. The server
/// accepts one non-empty UUID and replays the first answer when the same
/// key and payload are sent again.
const String idempotencyKeyHeader = 'Idempotency-Key';

/// A random version 4 UUID from [random] (callers pass `Random.secure()`
/// in production so keys cannot be guessed).
String newIdempotencyKey(Random random) {
  final b = List<int>.generate(16, (_) => random.nextInt(256));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  String hex(int from, int to) => b
      .sublist(from, to)
      .map((v) => v.toRadixString(16).padLeft(2, '0'))
      .join();
  return '${hex(0, 4)}-${hex(4, 6)}-${hex(6, 8)}-${hex(8, 10)}-${hex(10, 16)}';
}

/// Keeps one command attempt's key while its outcome is unknown, so a retry
/// of the **same** payload replays the same request instead of creating a
/// second one. A different payload, or any definitive answer, starts a new
/// attempt.
class IdempotentAttempts<P extends Object> {
  IdempotentAttempts(this._random);

  final Random _random;
  P? _payload;
  String? _key;

  /// The key for [payload]: the pending one when the payload is unchanged,
  /// otherwise a new one.
  String keyFor(P payload) {
    final pending = _key;
    if (pending != null && _payload == payload) return pending;
    _payload = payload;
    return _key = newIdempotencyKey(_random);
  }

  /// Forgets the pending attempt after a definitive answer (success or a
  /// refusal the server will repeat).
  void settle() {
    _payload = null;
    _key = null;
  }
}

/// Whether [failure] leaves a command's outcome unknown, so its attempt (and
/// key) must be kept for a retry: no answer, a timeout, an unreadable 2xx,
/// `429`, a `5xx` or a session closed meanwhile. Every other problem is a definitive answer.
bool isOutcomeUnknown(ApiFailure failure) => switch (failure) {
  ApiConnectivityFailure() ||
  ApiTimeoutFailure() ||
  ApiMalformedResponse() ||
  ApiSessionSuperseded() => true,
  ApiProblem(:final status) => status == 429 || status >= 500,
  ApiSessionExpired() => false,
};
