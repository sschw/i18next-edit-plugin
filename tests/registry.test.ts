import i18next from 'i18next';
import { createRegistry } from '../src/core/registry';

const E = (key: string, params: Record<string, unknown> = {}) => ({
  key,
  ns: 'common',
  lng: 'de',
  usedLng: 'de',
  params,
  missing: false,
});

test('dedupes identical entries', () => {
  const r = createRegistry();
  expect(r.register(E('a', { n: 1, m: 2 }))).toBe(r.register(E('a', { m: 2, n: 1 })));
  expect(r.size).toBe(1);
});

test('different params → different ids', () => {
  const r = createRegistry();
  expect(r.register(E('a', { n: 1 }))).not.toBe(r.register(E('a', { n: 2 })));
});

test('get returns the entry with its id', () => {
  const r = createRegistry();
  const id = r.register(E('a'));
  expect(r.get(id)).toEqual({ id, ...E('a') });
  expect(r.get(999)).toBeUndefined();
});

test('evicts least recently used beyond max', () => {
  const r = createRegistry(2);
  const a = r.register(E('a'));
  const b = r.register(E('b'));
  r.get(a);
  r.register(E('c'));
  expect(r.get(a)).toBeDefined();
  expect(r.get(b)).toBeUndefined();
  expect(r.size).toBe(2);
});

test('re-registering an evicted entry yields a new id', () => {
  const r = createRegistry(1);
  const a = r.register(E('a'));
  r.register(E('b'));
  expect(r.register(E('a'))).not.toBe(a);
});

test('a key that is no longer missing gets a new entry', () => {
  const r = createRegistry();
  const missing = r.register({ ...E('a'), missing: true });
  const id = r.register(E('a'));
  expect(id).not.toBe(missing);
  expect(r.get(id)!.missing).toBe(false);
});

test('the same lookup in two i18next instances gives two entries', () => {
  const r = createRegistry();
  const [one, two] = [i18next.createInstance(), i18next.createInstance()];
  const id = r.register({ ...E('a'), i18n: one });
  expect(r.register({ ...E('a'), i18n: one })).toBe(id);
  expect(r.register({ ...E('a'), i18n: two })).not.toBe(id);
});
