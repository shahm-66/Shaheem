// Validation of the build-time SHAHM API origin and the canonical route join.

import 'package:mobile_frontend/data/api/string_api.dart';

/// One API address per build, supplied with
/// `--dart-define=SHAHM_API_BASE_URL=<origin>`, for example
/// `http://127.0.0.1:5147` locally or `https://<service>.onrender.com`.
///
/// The variable holds the **origin only** (scheme, host, optional port).
/// The raw value, the `/api/v1` prefix and every operation path are defined
/// in [StringApi]; the prefix is added exactly once ([endpoint]) and a future
/// custom domain is only a new value and a new build. Empty or invalid → [baseUri] is null and features that
/// need the backend report "not configured" instead of pretending to
/// succeed. A Staging team-access token is never part of the app.
abstract final class ApiConfig {
  /// The configured base origin, or null when none (or an invalid one) was
  /// set.
  static Uri? get baseUri => parseBaseUri(StringApi.baseUrl);

  /// Hosts that may use plain `http`: this machine only (loopback names and
  /// the Android emulator's alias for it). Passwords travel in the sign-in and
  /// registration requests, so every other server needs `https`.
  static bool _isLoopback(String host) =>
      host == 'localhost' ||
      host == '127.0.0.1' ||
      host == '::1' ||
      host == '10.0.2.2' ||
      host.endsWith('.localhost');

  /// Accepts an `https` origin, or an `http` one on this machine: a host, an optional port and at most
  /// a trailing `/`. A path (such as `/api/v1`), query, fragment or user
  /// info makes the value invalid, so a misconfigured build shows "not
  /// configured" rather than calling a doubled or wrong path.
  static Uri? parseBaseUri(String raw) {
    final value = raw.trim();
    if (value.isEmpty) return null;
    final uri = Uri.tryParse(value);
    if (uri == null) return null;
    if (uri.scheme != 'http' && uri.scheme != 'https') return null;
    if (uri.scheme == 'http' && !_isLoopback(uri.host)) return null;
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
  /// never repeats the prefix; its dynamic segments are already encoded by
  /// [StringApi].
  static Uri endpoint(
    Uri baseUri,
    String operationPath, {
    Map<String, String>? query,
  }) {
    if (!operationPath.startsWith('/') || operationPath.startsWith('/api/')) {
      throw ArgumentError.value(
        operationPath,
        'operationPath',
        'must start with "/" and must not repeat ${StringApi.apiPrefix}',
      );
    }
    return baseUri.replace(
      path: '${StringApi.apiPrefix}$operationPath',
      queryParameters: query == null || query.isEmpty ? null : query,
    );
  }
}
