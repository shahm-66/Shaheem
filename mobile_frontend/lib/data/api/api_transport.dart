// The one HTTP transport of the Flutter app: URL joining, JSON, timeouts
// and error parsing for every SHAHM API call.

import 'dart:async';
import 'dart:convert';
import 'dart:io' show HandshakeException, SocketException;

import 'package:http/http.dart' as http;
import 'package:mobile_frontend/data/api/api_config.dart';
import 'package:mobile_frontend/data/api/api_failure.dart';

/// A 2xx answer. [body] is kept as text; the decode helpers turn a bad body
/// into [ApiMalformedResponse] so feature modules never parse blindly.
class ApiResponse {
  const ApiResponse(this.statusCode, this.headers, this.body);

  final int statusCode;

  /// Lower-case header names (as `package:http` reports them).
  final Map<String, String> headers;
  final String body;

  /// The body as a JSON object, or [ApiMalformedResponse].
  Map<String, dynamic> jsonObject() {
    try {
      final json = jsonDecode(body);
      if (json is Map<String, dynamic>) return json;
    } on Object {
      // Falls through to the typed failure.
    }
    throw ApiMalformedResponse(statusCode);
  }

  /// The body as a JSON array, or [ApiMalformedResponse].
  List<dynamic> jsonList() {
    try {
      final json = jsonDecode(body);
      if (json is List<dynamic>) return json;
    } on Object {
      // Falls through to the typed failure.
    }
    throw ApiMalformedResponse(statusCode);
  }
}

/// Sends requests to `<origin>/api/v1<path>` ([ApiConfig.endpoint]).
///
/// - JSON in and out (`Accept: application/json`; a body is encoded here);
/// - one time limit per request, covering the response body too;
/// - transport errors → [ApiConnectivityFailure] / [ApiTimeoutFailure];
///   a non-2xx answer → [ApiProblem] (RFC 9457 parsed, `Retry-After` read).
///
/// It never logs and never retries on its own: retrying is a per-operation
/// decision (only with the same idempotency key and payload). The native
/// client sends no `Origin`, which the session contract requires.
/// When the time limit passes the request is aborted
/// ([http.AbortableRequest], stabilization 2026-12-15): the connection is
/// closed, not left running in the background, and the caller gets
/// [ApiTimeoutFailure] as before. A timed-out command stays *unconfirmed*
/// (the server may have applied it); callers retry with the same idempotency
/// key. There is no caller-side cancellation yet: a request whose screen
/// closes, whose app goes to the background or whose session changes still
/// runs to its answer or its time limit, and its result is ignored by the
/// session-guarded caller. Closing the client surfaces as
/// [ApiConnectivityFailure].
class ShahmApiTransport {
  ShahmApiTransport({
    required this.baseUri,
    http.Client? client,
    this.timeout = const Duration(seconds: 15),
  }) : _client = client ?? http.Client();

  /// The configured origin ([ApiConfig.baseUri]).
  final Uri baseUri;
  final http.Client _client;

  /// Upper bound of one request; a slower answer is [ApiTimeoutFailure].
  final Duration timeout;

  /// Sends [method] to [operationPath], a path from `StringApi`.
  Future<ApiResponse> send(
    String method,
    String operationPath, {
    Map<String, String> headers = const {},
    Object? jsonBody,
    Map<String, String>? query,
  }) async {
    // Completed only when the time limit passes; it aborts the in-flight
    // request (socket and response stream) instead of abandoning it.
    final abort = Completer<void>();
    final request = http.AbortableRequest(
      method,
      ApiConfig.endpoint(baseUri, operationPath, query: query),
      abortTrigger: abort.future,
    );
    request.headers['Accept'] = 'application/json';
    request.headers.addAll(headers);
    if (jsonBody != null) {
      request.headers['Content-Type'] = 'application/json';
      request.body = jsonEncode(jsonBody);
    }

    final http.Response response;
    try {
      response = await _client
          .send(request)
          .then(http.Response.fromStream)
          .timeout(timeout);
    } on TimeoutException {
      abort.complete();
      throw const ApiTimeoutFailure();
    } on SocketException {
      throw const ApiConnectivityFailure();
    } on HandshakeException {
      throw const ApiConnectivityFailure();
    } on http.ClientException {
      throw const ApiConnectivityFailure();
    }

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return ApiResponse(response.statusCode, response.headers, response.body);
    }
    throw ApiProblem.parse(
      response.statusCode,
      response.body,
      response.headers,
    );
  }

  /// `Authorization: Bearer …` for an authorized call.
  static Map<String, String> bearer(String accessToken) => {
    'Authorization': 'Bearer $accessToken',
  };
}
