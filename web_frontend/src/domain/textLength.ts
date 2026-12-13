/**
 * Character count shared with the server and PostgreSQL (D-A116): Unicode code points, the way
 * PostgreSQL's `char_length` and `varchar(n)` count them and the server's `OrderRules.TextLength`
 * does. An emoji counts once, not as two UTF-16 units (`string.length` would count it twice).
 */
export function textLength(value: string | null | undefined): number {
  if (!value) return 0;
  let count = 0;
  for (const _ of value) count++;
  return count;
}
