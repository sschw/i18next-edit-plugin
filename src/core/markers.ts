/**
 * Zero-width marker format wrapped around every translated string while the
 * editor is enabled:  START + encodeId(id) + SEP + value + END
 *
 * U+FEFF only ever appears as the first char of a control token, the four
 * other chars are base-4 digits of the registry id (most significant first).
 */
export const START = '\uFEFF\u200C';
export const SEP = '\uFEFF\u200D';
export const END = '\uFEFF\u200B';
export const DIGITS = ['\u200B', '\u200C', '\u200D', '\u2060'] as const;

export function encodeId(id: number): string {
  let encoded = '';
  let remaining = Math.floor(id);
  do {
    encoded = DIGITS[remaining % 4] + encoded;
    remaining = Math.floor(remaining / 4);
  } while (remaining > 0);
  return encoded;
}

export function wrap(id: number, value: string): string {
  return START + encodeId(id) + SEP + value + END;
}
