import { strFromU8, unzipSync } from 'fflate';
import { crc32, zip } from '../src/editor/zip';

const utf8 = (s: string) => new TextEncoder().encode(s);

test('crc32 matches the standard check value', () => {
  expect(crc32(utf8('123456789'))).toBe(0xcbf43926);
  expect(crc32(new Uint8Array())).toBe(0);
});

test('zip round-trips through an independent reader', () => {
  const files = [
    { path: 'de/common.json', content: '{\n  "a": "Größe ✓"\n}\n' },
    { path: 'fr/überall.json', content: '' },
    { path: 'en/cart.json', content: 'x'.repeat(70_000) },
  ];
  const entries = unzipSync(zip(files));
  expect(Object.keys(entries)).toEqual(files.map((f) => f.path));
  for (const f of files) expect(strFromU8(entries[f.path]!)).toBe(f.content);
});

test('zip stores files uncompressed with UTF-8 names and the given date', () => {
  const out = zip([{ path: 'ä.json', content: '{}' }], new Date(2026, 11, 21, 8, 30, 14));
  const view = new DataView(out.buffer);
  expect(view.getUint32(0, true)).toBe(0x04034b50);
  expect(view.getUint16(6, true)).toBe(0x0800); // UTF-8 names
  expect(view.getUint16(8, true)).toBe(0); // stored
  expect(view.getUint16(10, true)).toBe((8 << 11) | (30 << 5) | 7);
  expect(view.getUint16(12, true)).toBe(((2026 - 1980) << 9) | (12 << 5) | 21);
  const end = out.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  expect(view.getUint16(end + 10, true)).toBe(1);
});

test('empty zip is a valid archive', () => {
  expect(zip([])).toHaveLength(22);
  expect(unzipSync(zip([]))).toEqual({});
});
