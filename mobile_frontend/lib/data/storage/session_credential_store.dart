// Secure, device-local storage of the Captain's refresh token.

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Persistence port for the native session's refresh token (D-P03 target:
/// platform secure storage). Only the refresh token is stored: the access
/// token stays in memory and the password is never stored.
abstract interface class SessionCredentialStore {
  /// The stored refresh token, or null when none (or it can't be read).
  Future<String?> readRefreshToken();

  /// Replaces the stored refresh token (after login or each rotation).
  Future<void> writeRefreshToken(String value);

  /// Removes it (logout, rejected session).
  Future<void> clear();
}

/// [SessionCredentialStore] backed by the iOS Keychain / Android Keystore,
/// with the same accessibility as the registration proof store (this device
/// only, readable after first unlock).
class SecureSessionCredentialStore implements SessionCredentialStore {
  SecureSessionCredentialStore({FlutterSecureStorage? storage})
    : _storage =
          storage ??
          const FlutterSecureStorage(
            iOptions: IOSOptions(
              accessibility: KeychainAccessibility.first_unlock_this_device,
            ),
          );

  static const String _key = 'shahm.captain_session.refresh.v1';

  final FlutterSecureStorage _storage;

  /// An unreadable value counts as "no session"; startup then opens Login.
  @override
  Future<String?> readRefreshToken() async {
    try {
      final value = await _storage.read(key: _key);
      return value == null || value.isEmpty ? null : value;
    } on Object {
      return null;
    }
  }

  @override
  Future<void> writeRefreshToken(String value) =>
      _storage.write(key: _key, value: value);

  @override
  Future<void> clear() => _storage.delete(key: _key);
}
