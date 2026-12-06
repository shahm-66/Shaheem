// Build-time address of the SHAHM backend and the canonical route join.

/// One API address per build, supplied with
/// `--dart-define=SHAHM_API_BASE_URL=<origin>`, for example
/// `http://127.0.0.1:5147` locally or `https://<service>.onrender.com`.
///
/// The variable holds the **origin only** (scheme, host, optional port).
/// `/api/v1` and every operation path live in code, so the prefix is added
/// exactly once ([endpoint]) and a future custom domain is only a new value
/// and a new build. Empty or invalid → [baseUri] is null and features that
/// need the backend report "not configured" instead of pretending to
/// succeed. A Staging team-access token is never part of the app.
abstract final class ApiConfig {
  /// The versioned API prefix; operation paths are relative to it.
  static const String apiPrefix = '/api/v1';

  static const String _baseUrl = String.fromEnvironment('SHAHM_API_BASE_URL');

  /// The configured base origin, or null when none (or an invalid one) was
  /// set.
  static Uri? get baseUri => parseBaseUri(_baseUrl);

  /// Accepts an `http`/`https` origin: a host, an optional port and at most
  /// a trailing `/`. A path (such as `/api/v1`), query, fragment or user
  /// info makes the value invalid, so a misconfigured build shows "not
  /// configured" rather than calling a doubled or wrong path.
  static Uri? parseBaseUri(String raw) {
    final value = raw.trim();
    if (value.isEmpty) return null;
    final uri = Uri.tryParse(value);
    if (uri == null) return null;
    if (uri.scheme != 'http' && uri.scheme != 'https') return null;
    if (uri.host.isEmpty || uri.userInfo.isNotEmpty) return null;
    if (uri.hasQuery || uri.hasFragment) return null;
    if (uri.path.isNotEmpty && uri.path != '/') return null;
    return Uri(
      scheme: uri.scheme,
      host: uri.host,
      port: uri.hasPort ? uri.port : null,
    );
  }

  /// `<origin>/api/v1<operationPath>`. [operationPath] starts with `/` and
  /// never repeats the prefix; path segments are the caller's job to encode
  /// (see [encodeSegment]).
  static Uri endpoint(
    Uri baseUri,
    String operationPath, {
    Map<String, String>? query,
  }) {
    if (!operationPath.startsWith('/') || operationPath.startsWith('/api/')) {
      throw ArgumentError.value(
        operationPath,
        'operationPath',
        'must start with "/" and must not repeat $apiPrefix',
      );
    }
    return baseUri.replace(
      path: '$apiPrefix$operationPath',
      queryParameters: query == null || query.isEmpty ? null : query,
    );
  }

  /// Encodes one path segment (for example a request id) for [endpoint].
  static String encodeSegment(String value) => Uri.encodeComponent(value);
}
