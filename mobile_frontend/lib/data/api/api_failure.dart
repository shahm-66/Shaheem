// Typed transport and API failures shared by every feature module.

import 'dart:convert';
import 'dart:io' show HttpDate;

/// Every failure the shared transport can report. Repositories translate
/// these into their feature's domain exceptions; screens never see them.
///
/// Transport failures (no answer: [ApiConnectivityFailure],
/// [ApiTimeoutFailure]) stay distinct from API answers ([ApiProblem]) and
/// from answers the client could not read ([ApiMalformedResponse]). None of
/// them ever carries a request body, a credential or a proof.
sealed class ApiFailure implements Exception {
  const ApiFailure();
}

/// The request could not reach the server (DNS, connection refused, TLS,
/// a closed client). Nothing is known about whether it was processed.
final class ApiConnectivityFailure extends ApiFailure {
  const ApiConnectivityFailure();

  @override
  String toString() => 'ApiConnectivityFailure()';
}

/// No answer within the client's time limit. The server may still have
/// processed the request: retry only with the same idempotency key.
final class ApiTimeoutFailure extends ApiFailure {
  const ApiTimeoutFailure();

  @override
  String toString() => 'ApiTimeoutFailure()';
}

/// A success status whose body is not the expected contract (wrong JSON,
/// missing fields), or a 2xx status the operation never returns.
final class ApiMalformedResponse extends ApiFailure {
  const ApiMalformedResponse(this.statusCode);

  final int statusCode;

  @override
  String toString() => 'ApiMalformedResponse($statusCode)';
}

/// The stored session ended: the refresh credential was refused (or a call
/// was still rejected after the one refresh). Local credentials are already
/// cleared; the user must sign in again.
final class ApiSessionExpired extends ApiFailure {
  const ApiSessionExpired();

  @override
  String toString() => 'ApiSessionExpired()';
}

/// The answer belongs to a session that has already been closed or replaced
/// on this device: a sign-out or another sign-in happened while the request
/// was running. Nothing is known about the current session, so callers must
/// not end it, and a command's outcome stays unknown.
final class ApiSessionSuperseded extends ApiFailure {
  const ApiSessionSuperseded();

  @override
  String toString() => 'ApiSessionSuperseded()';
}

/// A non-2xx answer. Parsed from RFC 9457 `application/problem+json` when
/// possible: [code] is the stable machine code clients decide on, never the
/// human [title]. A non-JSON error page (a proxy's 502, for example) gives a
/// null [code] and keeps only the [status].
final class ApiProblem extends ApiFailure {
  const ApiProblem({
    required this.status,
    this.code,
    this.title,
    this.fieldErrors = const {},
    this.traceId,
    this.retryAfter,
  });

  /// Parses a problem body and the `Retry-After` header. Never throws.
  factory ApiProblem.parse(
    int status,
    String body,
    Map<String, String> headers,
  ) {
    final retryAfter = parseRetryAfter(headers['retry-after']);
    try {
      final json = jsonDecode(body);
      if (json is! Map<String, dynamic>) {
        return ApiProblem(status: status, retryAfter: retryAfter);
      }
      final errors = <String, List<String>>{};
      final raw = json['errors'];
      if (raw is Map<String, dynamic>) {
        raw.forEach((field, codes) {
          if (codes is List) errors[field] = codes.whereType<String>().toList();
          if (codes is String) errors[field] = [codes];
        });
      }
      String? text(Object? v) => v is String && v.isNotEmpty ? v : null;
      return ApiProblem(
        status: status,
        code: text(json['code']),
        title: text(json['title']),
        fieldErrors: errors,
        traceId: text(json['traceId']),
        retryAfter: retryAfter,
      );
    } on Object {
      return ApiProblem(status: status, retryAfter: retryAfter);
    }
  }

  final int status;

  /// Stable error code (`invalid_credentials`, `validation_failed`, …).
  final String? code;

  /// Human summary from the server; for diagnostics only, never UI copy.
  final String? title;

  /// Field → stable field codes (`username` → `[username_unavailable]`).
  final Map<String, List<String>> fieldErrors;

  /// Correlation id for support, when the server supplied one.
  final String? traceId;

  /// From `Retry-After` (seconds or an HTTP date), when present.
  final Duration? retryAfter;

  /// `403 team_access_denied`: an environment (Staging gate) problem, never a
  /// session problem — callers must not refresh or sign out because of it.
  bool get isTeamAccessDenied => status == 403 && code == 'team_access_denied';

  /// Reads `Retry-After` as delta seconds or an HTTP date.
  static Duration? parseRetryAfter(String? header, {DateTime? now}) {
    if (header == null || header.trim().isEmpty) return null;
    final seconds = int.tryParse(header.trim());
    if (seconds != null) return seconds < 0 ? null : Duration(seconds: seconds);
    try {
      final at = HttpDate.parse(header.trim());
      final wait = at.difference(now ?? DateTime.now().toUtc());
      return wait.isNegative ? Duration.zero : wait;
    } on Object {
      return null;
    }
  }

  /// Never includes field values or bodies; codes and ids only.
  @override
  String toString() =>
      'ApiProblem($status, code: $code, fields: ${fieldErrors.keys.toList()}, traceId: $traceId)';
}
