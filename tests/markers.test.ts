import { wrap, encodeId, START, SEP, END } from '../src/core/markers';
import { tokenize, strip, hasMarkers } from '../src/editor/tokens';

test('round-trips ids', () => {
  for (const id of [0, 1, 3, 4, 255, 4999, 123456]) {
    const toks = tokenize(wrap(id, 'x'));
    expect(toks[0]).toMatchObject({ type: 'start', id });
    expect(toks[1]).toMatchObject({ type: 'end' });
  }
});

test('strip removes all markers and keeps value', () => {
  expect(strip(`a ${wrap(7, 'Hallo')} b`)).toBe('a Hallo b');
});

test('nested markers tokenize in order', () => {
  const s = wrap(1, `x ${wrap(2, 'y')} z`);
  expect(tokenize(s).map((t) => t.type)).toEqual(['start', 'start', 'end', 'end']);
  expect(strip(s)).toBe('x y z');
});

test('token indexes and lengths cover the marker text exactly', () => {
  const s = `ab${wrap(5, 'cd')}ef`;
  const toks = tokenize(s);
  let rest = s;
  for (const t of [...toks].reverse())
    rest = rest.slice(0, t.index) + rest.slice(t.index + t.length);
  expect(rest).toBe('abcdef');
});

test('markers are only zero-width chars', () => {
  expect((START + SEP + END + encodeId(99)).replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')).toBe('');
});

test('hasMarkers', () => {
  expect(hasMarkers('plain')).toBe(false);
  expect(hasMarkers(wrap(1, 'a'))).toBe(true);
});

test('unmatched tokens still stripped', () => {
  expect(strip(START + encodeId(3) + SEP + 'abc')).toBe('abc');
});

test('text without markers is returned unchanged', () => {
  expect(strip('Grüße 😀')).toBe('Grüße 😀');
  expect(tokenize('Grüße')).toEqual([]);
});
