// Secure, device-local storage of the outstanding registration reference.

import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// The only data kept on the device for a registration (D-A103): the opaque
/// request reference and its registration-scoped proof. Never the password,
/// never a session token.
class StoredRegistration {
  const StoredRegistration({required this.requestId, required this.proof});

  final String requestId;

  /// High-entropy secret that unlocks only this request's status read.
  final String proof;

  /// Never prints the proof.
  @override
  String toString() => 'StoredRegistration(requestId: $requestId)';
}

/// Persistence port for [StoredRegistration]; one value at most.
abstract interface class RegistrationCredentialStore {
  Future<StoredRegistration?> read();
  Future<void> write(StoredRegistration value);
  Future<void> clear();
}

/// [RegistrationCredentialStore] backed by the iOS Keychain / Android
/// Keystore (`flutter_secure_storage`). One JSON value under one key, so the
/// reference and proof are always written and removed together. On iOS the
/// item stays on this device (not synced, readable after first unlock).
class SecureRegistrationCredentialStore implements RegistrationCredentialStore {
  SecureRegistrationCredentialStore({FlutterSecureStorage? storage})
    : _storage =
          storage ??
          const FlutterSecureStorage(
            iOptions: IOSOptions(
              accessibility: KeychainAccessibility.first_unlock_this_device,
            ),
          );

  static const String _key = 'shahm.captain_registration.v1';

  final FlutterSecureStorage _storage;

  /// A missing, unreadable or malformed value reads as "nothing stored";
  /// the waiting screen then explains that the request can't be followed.
  @override
  Future<StoredRegistration?> read() async {
    try {
      final raw = await _storage.read(key: _key);
      if (raw == null) return null;
      final json = jsonDecode(raw);
      if (json is! Map<String, dynamic>) return null;
      final requestId = json['requestId'];
      final proof = json['proof'];
      if (requestId is! String || proof is! String) return null;
      if (requestId.isEmpty || proof.isEmpty) return null;
      return StoredRegistration(requestId: requestId, proof: proof);
    } on Object {
      return null;
    }
  }

  @override
  Future<void> write(StoredRegistration value) => _storage.write(
    key: _key,
    value: jsonEncode({'requestId': value.requestId, 'proof': value.proof}),
  );

  @override
  Future<void> clear() => _storage.delete(key: _key);
}
