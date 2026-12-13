// New-password rules (owner, D-P53): the same cases as the server and Flutter. Synthetic passwords only.
import { describe, expect, it } from 'vitest';
import { newPasswordCodes, newPasswordError, PASSWORD_HINT, passwordPolicyMessage, UNDERSCORE } from '@/domain/account';
import { generateTemporaryPassword } from '@/infrastructure/credentials';

describe('newPasswordCodes', () => {
  it.each(['Aa12345_', 'Kite47w_', '_Kite47w', '_Kite_47_w'])('accepts %j', (password) => expect(newPasswordCodes(password)).toEqual([]));

  it.each([
    ['', 'password_required'],
    ['Kite47_', 'password_too_short'],
    ['kite47w_', 'password_missing_uppercase'],
    ['KITE47W_', 'password_missing_lowercase'],
    ['Kitezxw_', 'password_missing_digit'],
    ['Kite47wx', 'password_missing_underscore'],
    ...['ـ', '-', '!', '@', '.', ' ', 'م', '٤', 'é', '😀'].map((extra) => [`Kite47w_${extra}`, 'password_invalid_character']),
    [' Kite47w_', 'password_invalid_character'],
    [`Kite47w_${'x'.repeat(121)}`, 'password_too_long'],
  ])('%j breaks only %s', (password, code) => expect(newPasswordCodes(password)).toEqual([code]));

  it('accepts 128 characters and finds the username around an underscore, whatever its case', () => {
    expect(newPasswordCodes(`Kite47w_${'x'.repeat(120)}`)).toEqual([]);
    expect(newPasswordCodes('X_Na_dia47', ' NADIA47 ')).toEqual(['password_contains_username']);
  });
});

describe('look-alikes and usernames with underscores', () => {
  it.each(['Kite47wـ', 'Kite47w-', 'Kite47w＿'])('%j has no underscore', (password) =>
    expect(newPasswordCodes(password)).toEqual(['password_missing_underscore', 'password_invalid_character']));

  it.each([['nadia_k', 'Xnadia_K47'], ['nadia_k', 'NadiaK_47x'], ['nadia_k', 'Na_diaK47x'], ['____', 'Kite47____']])('finds %j in %j', (username, password) =>
    expect(newPasswordCodes(password, username)).toEqual(['password_contains_username']));

  it.each(['____', 'k__', ''])('username %j does not refuse an unrelated password', (username) =>
    expect(newPasswordCodes('Kite47w_', username)).toEqual([]));
});

describe('messages', () => {
  it('use the exact underscore and never repeat the value', () => {
    expect(UNDERSCORE.codePointAt(0)).toBe(0x5f);
    expect(PASSWORD_HINT).toContain('«_»');
    const message = newPasswordError('kite-x')!;
    expect(message).toContain('«_»');
    expect(message).not.toContain('kite');
    expect(newPasswordError('Kite47w_')).toBeUndefined();
  });

  it('an unknown server code still gets a sentence', () => expect(passwordPolicyMessage(['password_new_rule'])).toMatch(/الشروط/));
});

it('every generated temporary password meets the rules, with one underscore and no tatweel', () => {
  for (let i = 0; i < 500; i++) {
    const password = generateTemporaryPassword();
    expect(newPasswordCodes(password)).toEqual([]);
    expect(password.split('_')).toHaveLength(2);
  }
});
