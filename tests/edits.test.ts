import i18next, { type i18n } from 'i18next';
import { createEditStore } from '../src/editor/edits';
import { fakeStorage, flakyStorage, throwingStorage } from './helpers/storage';

let i: i18n;
let mem: ReturnType<typeof fakeStorage>;

beforeEach(async () => {
  i = i18next.createInstance();
  await i.init({
    lng: 'de',
    fallbackLng: 'en',
    ns: ['common'],
    defaultNS: 'common',
    resources: { de: { common: { a: 'A', n: { b: 'B' } } }, en: { common: { only: 'EN' } } },
  });
  mem = fakeStorage();
});

const stored = () => JSON.parse(mem.getItem('k:edits')!) as Record<string, unknown>[];

test('save applies to store, persists, notifies', () => {
  const s = createEditStore(i, 'k', mem);
  const fn = vi.fn();
  s.subscribe(fn);
  s.save({ lng: 'de', ns: 'common', key: 'n.b', value: 'BB' });
  expect(i.getResource('de', 'common', 'n.b')).toBe('BB');
  expect(stored()[0]).toMatchObject({
    lng: 'de',
    ns: 'common',
    key: 'n.b',
    value: 'BB',
    original: 'B',
  });
  expect(fn).toHaveBeenCalled();
  expect(s.get('de', 'common', 'n.b')?.value).toBe('BB');
});

test('second save keeps first original', () => {
  const s = createEditStore(i, 'k', mem);
  s.save({ lng: 'de', ns: 'common', key: 'a', value: 'A1' });
  s.save({ lng: 'de', ns: 'common', key: 'a', value: 'A2' });
  expect(s.list()).toHaveLength(1);
  expect(s.get('de', 'common', 'a')).toMatchObject({ value: 'A2', original: 'A' });
});

test('re-applies persisted edits on start for loaded bundles', () => {
  mem.setItem(
    'k:edits',
    JSON.stringify([
      { lng: 'de', ns: 'common', key: 'a', value: 'AA', original: 'A', updatedAt: 1 },
    ]),
  );
  const s = createEditStore(i, 'k', mem);
  expect(i.getResource('de', 'common', 'a')).toBe('AA');
  expect(s.get('de', 'common', 'a')?.stale).toBeFalsy();
});

test('applies on "loaded" event for bundles loaded later', () => {
  mem.setItem(
    'k:edits',
    JSON.stringify([
      { lng: 'fr', ns: 'common', key: 'a', value: 'FR!', original: 'x', updatedAt: 1 },
    ]),
  );
  createEditStore(i, 'k', mem);
  i.addResourceBundle('fr', 'common', { a: 'x' });
  i.emit('loaded', { fr: { common: true } });
  expect(i.getResource('fr', 'common', 'a')).toBe('FR!');
});

test('marks stale when source differs from original', () => {
  mem.setItem(
    'k:edits',
    JSON.stringify([
      { lng: 'de', ns: 'common', key: 'a', value: 'AA', original: 'OLD', updatedAt: 1 },
    ]),
  );
  const s = createEditStore(i, 'k', mem);
  expect(s.get('de', 'common', 'a')?.stale).toBe(true);
  expect(i.getResource('de', 'common', 'a')).toBe('AA');
});

test('revert restores original', () => {
  const s = createEditStore(i, 'k', mem);
  s.save({ lng: 'de', ns: 'common', key: 'a', value: 'X' });
  s.revert('de', 'common', 'a');
  expect(i.getResource('de', 'common', 'a')).toBe('A');
  expect(s.list()).toHaveLength(0);
  expect(stored()).toEqual([]);
});

test('revert of new key removes it', () => {
  const s = createEditStore(i, 'k', mem);
  s.save({ lng: 'de', ns: 'common', key: 'only', value: 'NUR', fallbackLng: 'en' });
  expect(i.t('only')).toBe('NUR');
  s.revert('de', 'common', 'only');
  expect(i.getResource('de', 'common', 'only')).toBeUndefined();
  expect(i.t('only')).toBe('EN');
});

test('revert of new nested key removes only the leaf', () => {
  const s = createEditStore(i, 'k', mem);
  s.save({ lng: 'de', ns: 'common', key: 'n.c', value: 'C' });
  s.revert('de', 'common', 'n.c');
  expect(i.getResource('de', 'common', 'n.c')).toBeUndefined();
  expect(i.getResource('de', 'common', 'n.b')).toBe('B');
});

test('discardAll clears storage and restores originals', () => {
  const s = createEditStore(i, 'k', mem);
  s.save({ lng: 'de', ns: 'common', key: 'a', value: 'X' });
  s.save({ lng: 'de', ns: 'common', key: 'only', value: 'Y', fallbackLng: 'en' });
  s.discardAll();
  expect(s.list()).toEqual([]);
  expect(stored()).toEqual([]);
  expect(i.getResource('de', 'common', 'a')).toBe('A');
  expect(i.getResource('de', 'common', 'only')).toBeUndefined();
});

test('changeCount ignores edits equal to original', () => {
  const s = createEditStore(i, 'k', mem);
  s.save({ lng: 'de', ns: 'common', key: 'a', value: 'A' });
  s.save({ lng: 'de', ns: 'common', key: 'n.b', value: 'B2' });
  expect(s.changeCount()).toBe(1);
});

test('keeps edits in memory when storage throws', () => {
  const s = createEditStore(i, 'k', throwingStorage());
  s.save({ lng: 'de', ns: 'common', key: 'a', value: 'X' });
  expect(s.persistent).toBe(false);
  expect(s.list()).toHaveLength(1);
  expect(i.getResource('de', 'common', 'a')).toBe('X');
});

test('no storage at all → not persistent', () => {
  const s = createEditStore(i, 'k', undefined);
  expect(s.persistent).toBe(false);
});

test('corrupt storage JSON is ignored, not thrown', () => {
  mem.setItem('k:edits', '{not json');
  const s = createEditStore(i, 'k', mem);
  expect(s.list()).toEqual([]);
  mem.setItem('k:edits', JSON.stringify([{ nope: true }, null, 3]));
  expect(createEditStore(i, 'k', mem).list()).toEqual([]);
});

test('dispose stops listening to loaded events', () => {
  mem.setItem(
    'k:edits',
    JSON.stringify([
      { lng: 'fr', ns: 'common', key: 'a', value: 'FR!', original: 'x', updatedAt: 1 },
    ]),
  );
  const s = createEditStore(i, 'k', mem);
  s.dispose();
  i.addResourceBundle('fr', 'common', { a: 'x' });
  i.emit('loaded', { fr: { common: true } });
  expect(i.getResource('fr', 'common', 'a')).toBe('x');
});

describe('several tabs sharing one storage', () => {
  async function tab() {
    const t = i18next.createInstance();
    await t.init({
      lng: 'de',
      ns: ['common'],
      defaultNS: 'common',
      resources: { de: { common: { a: 'A', b: 'B', c: 'C' } } },
    });
    return t;
  }

  test('edits saved in two open tabs are both kept', async () => {
    const shared = fakeStorage();
    const a = createEditStore(await tab(), 'k', shared);
    const b = createEditStore(await tab(), 'k', shared);
    a.save({ lng: 'de', ns: 'common', key: 'a', value: 'A from tab A' });
    b.save({ lng: 'de', ns: 'common', key: 'b', value: 'B from tab B' });
    const reloaded = createEditStore(await tab(), 'k', shared);
    expect(
      reloaded
        .list()
        .map((r) => r.value)
        .sort(),
    ).toEqual(['A from tab A', 'B from tab B']);
  });

  test('revert in one tab does not resurrect or drop the other tab’s edits', async () => {
    const shared = fakeStorage();
    const a = createEditStore(await tab(), 'k', shared);
    const b = createEditStore(await tab(), 'k', shared);
    a.save({ lng: 'de', ns: 'common', key: 'a', value: 'A1' });
    b.save({ lng: 'de', ns: 'common', key: 'b', value: 'B1' });
    a.revert('de', 'common', 'a');
    b.save({ lng: 'de', ns: 'common', key: 'c', value: 'C1' });
    const reloaded = createEditStore(await tab(), 'k', shared);
    expect(
      reloaded
        .list()
        .map((r) => r.key)
        .sort(),
    ).toEqual(['b', 'c']);
  });

  test('a storage event from another tab updates this tab', async () => {
    const shared = fakeStorage();
    const ti = await tab();
    const a = createEditStore(await tab(), 'k', shared);
    const b = createEditStore(ti, 'k', shared);
    const fn = vi.fn();
    b.subscribe(fn);
    a.save({ lng: 'de', ns: 'common', key: 'a', value: 'A from tab A' });
    window.dispatchEvent(new StorageEvent('storage', { key: 'k:edits' }));
    expect(b.get('de', 'common', 'a')?.value).toBe('A from tab A');
    expect(ti.getResource('de', 'common', 'a')).toBe('A from tab A');
    expect(fn).toHaveBeenCalled();
    b.dispose();
  });
});

test('re-applies edits when the app adds a bundle directly (addResourceBundle)', async () => {
  mem.setItem(
    'k:edits',
    JSON.stringify([
      { lng: 'fr', ns: 'common', key: 'a', value: 'FR!', original: 'x', updatedAt: 1 },
    ]),
  );
  createEditStore(i, 'k', mem);
  i.addResourceBundle('fr', 'common', { a: 'x' });
  expect(i.getResource('fr', 'common', 'a')).toBe('FR!');
});

describe('storage failures and cross-tab sync', () => {
  async function tab(
    resources: Record<string, Record<string, Record<string, string>>> = {
      de: { common: { a: 'A', b: 'B' } },
    },
  ) {
    const t = i18next.createInstance();
    await t.init({ lng: 'de', ns: ['common'], defaultNS: 'common', resources });
    return t;
  }
  const storageEvent = () => window.dispatchEvent(new StorageEvent('storage', { key: 'k:edits' }));

  test('after a failed write, another tab\u2019s storage event keeps this tab\u2019s unsaved edits', async () => {
    const shared = flakyStorage();
    const ta = await tab();
    const a = createEditStore(ta, 'k', shared);
    const b = createEditStore(await tab(), 'k', shared);
    shared.failWrites = true;
    a.save({ lng: 'de', ns: 'common', key: 'a', value: 'A unsaved' });
    expect(a.persistent).toBe(false);
    shared.failWrites = false;
    b.save({ lng: 'de', ns: 'common', key: 'b', value: 'B from tab B' });
    storageEvent();
    expect(a.get('de', 'common', 'a')?.value).toBe('A unsaved');
    expect(ta.getResource('de', 'common', 'a')).toBe('A unsaved');
    expect(a.get('de', 'common', 'b')?.value).toBe('B from tab B');
    a.dispose();
    b.dispose();
  });

  test('after a failed write, a later discard is still saved', async () => {
    const shared = flakyStorage();
    const s = createEditStore(await tab(), 'k', shared);
    s.save({ lng: 'de', ns: 'common', key: 'a', value: 'A1' });
    shared.failWrites = true;
    s.save({ lng: 'de', ns: 'common', key: 'b', value: 'huge' });
    shared.failWrites = false;
    s.discardAll();
    expect(s.persistent).toBe(true);
    s.dispose();
    expect(createEditStore(await tab(), 'k', shared).list()).toEqual([]);
  });

  test('a revert in another tab does not create a bundle for a language this tab has not loaded', async () => {
    const shared = fakeStorage();
    const ta = await tab({ de: { common: { a: 'A' } } });
    const a = createEditStore(ta, 'k', shared);
    const b = createEditStore(await tab({ fr: { common: { a: 'Fa', b: 'Fb' } } }), 'k', shared);
    b.save({ lng: 'fr', ns: 'common', key: 'a', value: 'Fa!' });
    storageEvent();
    b.revert('fr', 'common', 'a');
    storageEvent();
    expect(ta.hasResourceBundle('fr', 'common')).toBe(false);
    a.dispose();
    b.dispose();
  });

  test('a cleared stale flag does not come back after an unrelated save', async () => {
    const shared = fakeStorage({
      'k:edits': JSON.stringify([
        {
          lng: 'de',
          ns: 'common',
          key: 'a',
          value: 'A',
          original: 'OLD',
          updatedAt: 1,
          stale: true,
        },
      ]),
    });
    const s = createEditStore(await tab(), 'k', shared);
    expect(s.get('de', 'common', 'a')?.stale).toBe(false);
    s.save({ lng: 'de', ns: 'common', key: 'b', value: 'B2' });
    expect(s.get('de', 'common', 'a')?.stale).toBe(false);
    s.dispose();
  });
});
