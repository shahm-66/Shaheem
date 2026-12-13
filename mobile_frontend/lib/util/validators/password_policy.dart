// The owner's rules for a new password (D-P53), checked on the device before
// anything is sent.

/// Rules a **new** password must meet; the same ones the server enforces for
/// every role.
///
/// [brokenRules] returns the server's own field codes
/// (`docs/backend/API_CONTRACTS.md`), so a local check and a server refusal
/// show the same message. It is a convenience: the server decides, and only
/// it knows the list of common passwords. It must never run at sign-in,
/// where an existing password may predate these rules (D-A65).
abstract final class PasswordPolicy {
  /// Length bounds in Unicode code points, inclusive.
  static const int minLength = 8;
  static const int maxLength = 128;

  /// The only permitted symbol: ASCII underscore (U+005F).
  static const String underscore = '_';

  /// Shortest username, without its underscores, that is also searched for
  /// with underscores ignored. Below this, a name such as `a___` would
  /// refuse every password holding an "a".
  static const int _minFoldedUsernameLength = 3;

  static final RegExp _notAllowed = RegExp('[^A-Za-z0-9$underscore]');

  /// The server's comparison copy: lower case, without underscores.
  static String _fold(String value) =>
      value.replaceAll(underscore, '').toLowerCase();

  /// Whether [password] holds [username], as written or with underscores
  /// ignored on both sides, whatever the case.
  static bool _containsUsername(String password, String username) {
    if (username.isEmpty) return false;
    if (password.toLowerCase().contains(username.toLowerCase())) return true;
    final name = _fold(username);
    return name.length >= _minFoldedUsernameLength &&
        _fold(password).contains(name);
  }

  /// The codes of every rule [password] breaks, length first; empty when it
  /// may be sent. The value is checked exactly as typed, never trimmed. An
  /// empty password reports only `password_required`.
  static List<String> brokenRules(String password, {String username = ''}) {
    if (password.isEmpty) return const ['password_required'];
    final length = password.runes.length;
    return [
      if (length < minLength) 'password_too_short',
      if (length > maxLength) 'password_too_long',
      if (!password.contains(RegExp('[A-Z]'))) 'password_missing_uppercase',
      if (!password.contains(RegExp('[a-z]'))) 'password_missing_lowercase',
      if (!password.contains(RegExp('[0-9]'))) 'password_missing_digit',
      if (!password.contains(underscore)) 'password_missing_underscore',
      if (password.contains(_notAllowed)) 'password_invalid_character',
      if (_containsUsername(password, username)) 'password_contains_username',
    ];
  }
}
