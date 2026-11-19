import { DIGITS, END, SEP, START } from '../core/markers';

export type Token =
  | { type: 'start'; id: number; index: number; length: number }
  | { type: 'end'; index: number; length: number };

/** First char of every marker token. */
const FRAME = '\uFEFF';

export function hasMarkers(text: string): boolean {
  return text.includes(FRAME);
}

/** Reads the base-4 id that starts at `from`; `digitCount` is 0 when there is none. */
function readId(text: string, from: number): { id: number; digitCount: number } {
  let id = 0;
  let digitCount = 0;
  for (;;) {
    const digit = DIGITS.indexOf(text[from + digitCount] as (typeof DIGITS)[number]);
    if (digit === -1) return { id, digitCount };
    id = id * 4 + digit;
    digitCount++;
  }
}

/** Finds all START(+id+SEP) and END tokens in document order. */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let frameIndex = text.indexOf(FRAME);
  while (frameIndex !== -1) {
    let token: Token | undefined;
    if (text.startsWith(END, frameIndex)) {
      token = { type: 'end', index: frameIndex, length: END.length };
    } else if (text.startsWith(START, frameIndex)) {
      const idStart = frameIndex + START.length;
      const { id, digitCount } = readId(text, idStart);
      const sepIndex = idStart + digitCount;
      if (digitCount > 0 && text.startsWith(SEP, sepIndex)) {
        token = {
          type: 'start',
          id,
          index: frameIndex,
          length: sepIndex + SEP.length - frameIndex,
        };
      }
    }
    if (token) {
      tokens.push(token);
      frameIndex = text.indexOf(FRAME, frameIndex + token.length);
    } else {
      // Stray frame char (e.g. a real BOM or a lone SEP): skip it.
      frameIndex = text.indexOf(FRAME, frameIndex + 1);
    }
  }
  return tokens;
}

/** Removes every marker token, plus any orphan SEP tokens. */
export function strip(text: string): string {
  if (!hasMarkers(text)) return text;
  let result = '';
  let copiedUpTo = 0;
  for (const token of tokenize(text)) {
    result += text.slice(copiedUpTo, token.index);
    copiedUpTo = token.index + token.length;
  }
  result += text.slice(copiedUpTo);
  return result.split(SEP).join('');
}
