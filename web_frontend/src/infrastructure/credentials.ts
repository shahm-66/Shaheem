import { UNDERSCORE } from '@/domain/account';

/** Letters and digits without look-alikes (0/O, 1/l/I), so a handed-over password is read correctly. */
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const LENGTH = 12;

const randomIndex = (size: number) => crypto.getRandomValues(new Uint32Array(1))[0] % size;
const pick = (alphabet: string) => alphabet[randomIndex(alphabet.length)];

/**
 * One-time temporary password from the browser's CSPRNG (demo password reset). It always meets the
 * new-password rules: one character of each required kind, the rest at random, then shuffled.
 */
export function generateTemporaryPassword(): string {
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), UNDERSCORE];
  while (chars.length < LENGTH) chars.push(pick(UPPER + LOWER + DIGITS));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
