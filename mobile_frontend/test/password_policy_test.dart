// Unit tests for the new-password rules (D-P53). Every password is synthetic.

import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_frontend/util/validators/password_policy.dart';
import 'package:mobile_frontend/util/validators/validators.dart';

void main() {
  test('eight characters pass when every rule is met', () {
    for (final ok in ['Aa12345_', 'Kite47w_', '_Kite47w', '_Kite_47_w']) {
      expect(PasswordPolicy.brokenRules(ok), isEmpty, reason: ok);
    }
    expect(PasswordPolicy.underscore.runes.single, 0x5F);
  });

  test('each broken rule reports only its own code', () {
    for (final (value, code) in [
      ('Kite47_', 'password_too_short'),
      ('kite47w_', 'password_missing_uppercase'),
      ('KITE47W_', 'password_missing_lowercase'),
      ('Kitezxw_', 'password_missing_digit'),
      ('Kite47wx', 'password_missing_underscore'),
      for (final extra in ['ـ', '-', '!', '@', '.', ' ', '\n', 'م', '٤', 'é'])
        ('Kite47w_$extra', 'password_invalid_character'),
      (' Kite47w_', 'password_invalid_character'),
      ('Kite47w_😀', 'password_invalid_character'),
    ]) {
      expect(PasswordPolicy.brokenRules(value), [code], reason: value);
    }
  });

  test('empty, maximum length and the username', () {
    expect(PasswordPolicy.brokenRules(''), ['password_required']);
    expect(PasswordPolicy.brokenRules('Kite47w_${'x' * 120}'), isEmpty);
    expect(PasswordPolicy.brokenRules('Kite47w_${'x' * 121}'), [
      'password_too_long',
    ]);
    expect(PasswordPolicy.brokenRules('X_Na_dia47', username: 'nadia47'), [
      'password_contains_username',
    ]);
  });

  test('a former symbol or a hyphen does not stand in for the underscore', () {
    for (final value in ['Kite47wـ', 'Kite47w-']) {
      expect(PasswordPolicy.brokenRules(value), [
        'password_missing_underscore',
        'password_invalid_character',
      ], reason: value);
    }
  });

  test('a username with underscores is found however they are placed', () {
    for (final (username, value) in [
      ('nadia_k', 'Xnadia_K47'),
      ('nadia_k', 'NadiaK_47x'),
      ('nadia_k', 'Na_diaK47x'),
      ('____', 'Kite47____'),
    ]) {
      expect(
        PasswordPolicy.brokenRules(value, username: username),
        ['password_contains_username'],
        reason: '$username in $value',
      );
    }
    // Almost only underscores: unrelated passwords stay allowed.
    for (final username in ['____', 'k___']) {
      expect(
        PasswordPolicy.brokenRules('Kite47w_', username: username),
        isEmpty,
      );
    }
  });

  test('sign-in never applies the rules: earlier passwords still work', () {
    expect(Validators.loginPassword('river clouds'), isNull);
    expect(Validators.loginPassword('Kite47wـ'), isNull);
    expect(PasswordPolicy.brokenRules('river clouds'), isNotEmpty);
  });
}
