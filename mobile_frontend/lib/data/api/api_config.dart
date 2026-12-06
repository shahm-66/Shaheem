// Build-time address of the SHAHM backend.

/// The SHAHM API base address, supplied at build time with
/// `--dart-define=SHAHM_API_BASE_URL=http://127.0.0.1:5080` (no trailing
/// slash). Empty when not configured: features that need the backend then
/// report "not configured" instead of pretending to succeed. A Staging
/// team-access token is never part of the app (it stays in the team testing
/// environment).
abstract final class ApiConfig {
  static const String _baseUrl = String.fromEnvironment('SHAHM_API_BASE_URL');

  /// The configured base URI, or null when none (or an invalid one) was set.
  static Uri? get baseUri {
    if (_baseUrl.isEmpty) return null;
    final uri = Uri.tryParse(_baseUrl);
    if (uri == null || !uri.hasScheme || uri.host.isEmpty) return null;
    return uri;
  }
}
