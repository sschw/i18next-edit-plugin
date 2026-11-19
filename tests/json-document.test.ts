import {
  detectFormat,
  fromObject,
  resolveKeyPath,
  defaultKeyPath,
  setValue,
  sortDocument,
  siblingKeys,
} from '../src/editor/json/document';

const SRC =
  '{\n  "404": "Not found",\n  "a": {\n    "x": "\\u00e9t\\u00e9",\n    "z": 1.0\n  },\n  "b.c": "flat",\n  "b": "B"\n}\n';

test('no-op patch is byte-identical', () => {
  expect(setValue(SRC, ['b'], 'B', detectFormat(SRC))).toBe(SRC);
});

test('patch changes only that value, keeps "404" first and escapes elsewhere', () => {
  const out = setValue(SRC, ['a', 'x'], 'neu', detectFormat(SRC));
  expect(out).toBe(SRC.replace('"\\u00e9t\\u00e9"', '"neu"'));
});

test('escapes special characters in patched values', () => {
  const v = 'He said "hi"\\ \n😀 \u2028 </script>';
  const out = setValue(SRC, ['b'], v, detectFormat(SRC));
  expect(JSON.parse(out).b).toBe(v);
  expect(out.replace(`"b": ${JSON.stringify(v)}`, '"b": "B"')).toBe(SRC);
});

test('resolveKeyPath prefers flat key, then nested, honours keySeparator false', () => {
  expect(resolveKeyPath(SRC, 'b.c', '.')).toEqual(['b.c']);
  expect(resolveKeyPath(SRC, 'a.x', '.')).toEqual(['a', 'x']);
  expect(resolveKeyPath(SRC, 'a.x', false)).toBeNull();
  expect(resolveKeyPath(SRC, 'b.c', false)).toEqual(['b.c']);
  expect(resolveKeyPath(SRC, 'a.q', '.')).toBeNull();
  expect(resolveKeyPath(SRC, '404', '.')).toEqual(['404']);
});

test('resolveKeyPath does not stop at an object value', () => {
  expect(resolveKeyPath(SRC, 'a', '.')).toBeNull();
});

test('mixed nesting: {"a": {"b.c": 1}} resolves a.b.c', () => {
  expect(resolveKeyPath('{"a":{"b.c":"v"}}', 'a.b.c', '.')).toEqual(['a', 'b.c']);
});

test('custom key separator', () => {
  expect(resolveKeyPath('{"a":{"b":"v"}}', 'a|b', '|')).toEqual(['a', 'b']);
});

test('defaultKeyPath', () => {
  expect(defaultKeyPath('a.b.c', '.')).toEqual(['a', 'b', 'c']);
  expect(defaultKeyPath('a.b', false)).toEqual(['a.b']);
});

test('siblingKeys returns key order of the parent object', () => {
  expect(siblingKeys(SRC, ['a', 'x'])).toEqual(['x', 'z']);
  expect(siblingKeys(SRC, ['b'])).toEqual(['404', 'a', 'b.c', 'b']);
  expect(siblingKeys(SRC, ['nope', 'x'])).toEqual([]);
});

test('new key inserted after nearest preceding sibling from reference order', () => {
  const t = '{\n  "a": "1",\n  "c": "3"\n}\n';
  expect(setValue(t, ['b'], '2', detectFormat(t), ['a', 'b', 'c'])).toBe(
    '{\n  "a": "1",\n  "b": "2",\n  "c": "3"\n}\n',
  );
});

test('new key with no preceding sibling in target goes first', () => {
  const t = '{\n  "c": "3"\n}\n';
  expect(setValue(t, ['a'], '1', detectFormat(t), ['a', 'b', 'c'])).toBe(
    '{\n  "a": "1",\n  "c": "3"\n}\n',
  );
});

test('new key without reference is appended; missing parents created', () => {
  const t = '{\n  "a": "1"\n}\n';
  expect(JSON.parse(setValue(t, ['x', 'y'], 'v', detectFormat(t)))).toEqual({
    a: '1',
    x: { y: 'v' },
  });
  expect(setValue(t, ['z'], 'v', detectFormat(t)).indexOf('"z"')).toBeGreaterThan(t.indexOf('"a"'));
});

test('insert into empty object keeps formatting', () => {
  const f = detectFormat('{}\n');
  expect(setValue('{}\n', ['a'], 'x', f)).toBe('{\n  "a": "x"\n}\n');
});

test('detectFormat: tabs, 4 spaces, CRLF, no final newline', () => {
  expect(detectFormat('{\n\t"a": 1\n}')).toEqual({ indent: '\t', eol: '\n', finalNewline: false });
  expect(detectFormat('{\r\n    "a": 1\r\n}\r\n')).toEqual({
    indent: '    ',
    eol: '\r\n',
    finalNewline: true,
  });
  expect(detectFormat('{}')).toEqual({ indent: '  ', eol: '\n', finalNewline: true });
});

test('detectFormat fallback fills what cannot be detected', () => {
  expect(detectFormat('{}', { indent: '\t', eol: '\r\n' })).toEqual({
    indent: '\t',
    eol: '\r\n',
    finalNewline: true,
  });
});

test('CRLF preserved on insert', () => {
  const t = '{\r\n  "a": "1"\r\n}\r\n';
  const out = setValue(t, ['b', 'c'], 'v', detectFormat(t));
  expect(out.replace(/\r\n/g, '')).not.toContain('\n');
  expect(JSON.parse(out)).toEqual({ a: '1', b: { c: 'v' } });
});

test('tab indentation preserved on insert', () => {
  const t = '{\n\t"a": "1"\n}\n';
  expect(setValue(t, ['b'], '2', detectFormat(t))).toBe('{\n\t"a": "1",\n\t"b": "2"\n}\n');
});

test('sortDocument sorts recursively incl. number-like keys as strings', () => {
  const t = '{\n  "b": "1",\n  "404": "x",\n  "a": { "d": "1", "c": "2" }\n}\n';
  const out = sortDocument(t, detectFormat(t));
  expect(Object.keys(JSON.parse(out).a)).toEqual(['c', 'd']);
  expect(out.indexOf('"404"')).toBeLessThan(out.indexOf('"a"'));
  expect(out.indexOf('"a"')).toBeLessThan(out.indexOf('"b"'));
  expect(out).toBe(
    '{\n  "404": "x",\n  "a": {\n    "c": "2",\n    "d": "1"\n  },\n  "b": "1"\n}\n',
  );
});

test('sortDocument keeps raw value text (escapes)', () => {
  const t = '{"b":"\\u00e9","a":1.0}';
  expect(sortDocument(t, detectFormat(t))).toBe('{\n  "a": 1.0,\n  "b": "\\u00e9"\n}\n');
});

test('fromObject applies format', () => {
  expect(fromObject({ a: 'x' }, { indent: '\t', eol: '\r\n', finalNewline: true })).toBe(
    '{\r\n\t"a": "x"\r\n}\r\n',
  );
  expect(fromObject({}, { indent: '  ', eol: '\n', finalNewline: false })).toBe('{}');
});

test('array elements resolve to numeric path segments and can be patched', () => {
  const t = '{\n  "features": [\n    "Fast",\n    "Small"\n  ]\n}\n';
  expect(resolveKeyPath(t, 'features.0', '.')).toEqual(['features', 0]);
  expect(resolveKeyPath(t, 'features.5', '.')).toBeNull();
  expect(setValue(t, ['features', 0], 'Schnell', detectFormat(t))).toBe(
    t.replace('"Fast"', '"Schnell"'),
  );
});

test('array elements inside objects inside arrays', () => {
  const t = '{"list":[{"name":"a"},{"name":"b"}]}';
  expect(resolveKeyPath(t, 'list.1.name', '.')).toEqual(['list', 1, 'name']);
});

test('array index past the end (or into a missing array) is refused, not misplaced', () => {
  expect(() => setValue('{}', ['features', 1], 'x', detectFormat('{}'))).toThrow();
  const t = '{"f":["a"]}';
  expect(() => setValue(t, ['f', 3], 'd', detectFormat(t))).toThrow();
  expect(JSON.parse(setValue(t, ['f', 1], 'b', detectFormat(t)))).toEqual({ f: ['a', 'b'] });
  expect(JSON.parse(setValue('{}', ['f', 0], 'x', detectFormat('{}')))).toEqual({ f: ['x'] });
});
