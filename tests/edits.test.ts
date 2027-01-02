import i18next, { type i18n } from 'i18next';
import { createEditStore, createLocalChanges } from '../src/editor/edits';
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
          value: 'A edited',
          original: 'A',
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

const persisted = (...records: Record<string, unknown>[]) =>
  mem.setItem('k:edits', JSON.stringify(records.map((r) => ({ updatedAt: 1, ...r }))));

describe('edits that have landed in the source', () => {
  // Each test uses its own value: values written earlier on the page never count as landed.
  async function withSource(a: string) {
    const t = i18next.createInstance();
    await t.init({ lng: 'de', ns: ['common'], resources: { de: { common: { a } } } });
    return t;
  }

  test('are dropped on start and from storage', async () => {
    persisted({ lng: 'de', ns: 'common', key: 'a', value: 'Landed 1', original: 'OLD' });
    const s = createEditStore(await withSource('Landed 1'), 'k', mem);
    expect(s.list()).toEqual([]);
    expect(stored()).toEqual([]);
  });

  test('do not override a later change of the source', async () => {
    persisted({ lng: 'de', ns: 'common', key: 'a', value: 'Landed 2', original: 'OLD' });
    createEditStore(await withSource('Landed 2'), 'k', mem).dispose();
    const later = await withSource('Changed by a developer');
    createEditStore(later, 'k', mem);
    expect(later.getResource('de', 'common', 'a')).toBe('Changed by a developer');
  });

  test('are dropped when their bundle loads later', () => {
    persisted({ lng: 'fr', ns: 'common', key: 'a', value: 'Landed 3', original: 'OLD' });
    const s = createEditStore(i, 'k', mem);
    expect(s.list()).toHaveLength(1);
    i.addResourceBundle('fr', 'common', { a: 'Landed 3' });
    expect(s.list()).toEqual([]);
    expect(stored()).toEqual([]);
  });

  test('an edit this page applied itself is kept when i18next reports the bundle as loaded', () => {
    persisted({ lng: 'fr', ns: 'common', key: 'a', value: 'Pending 1', original: 'x' });
    const s = createEditStore(i, 'k', mem);
    i.addResourceBundle('fr', 'common', { a: 'x' });
    i.emit('loaded', { fr: { common: true } });
    expect(s.get('fr', 'common', 'a')?.value).toBe('Pending 1');
  });

  test('an edit written into a resource object shared with a second instance is kept', async () => {
    const resources = { de: { common: { a: 'x' } } };
    const instance = async () => {
      const t = i18next.createInstance();
      await t.init({ lng: 'de', ns: ['common'], resources });
      return t;
    };
    createEditStore(await instance(), 'k', mem).save({
      lng: 'de',
      ns: 'common',
      key: 'a',
      value: 'Pending 2',
    });
    const second = createEditStore(await instance(), 'k', mem);
    expect(second.get('de', 'common', 'a')?.value).toBe('Pending 2');
  });
});

describe('edits whose source changed', () => {
  beforeEach(() =>
    persisted({ lng: 'de', ns: 'common', key: 'a', value: 'Mine', original: 'OLD' }),
  );

  test('expose the current source text', () => {
    expect(createEditStore(i, 'k', mem).get('de', 'common', 'a')).toMatchObject({
      stale: true,
      source: 'A',
    });
  });

  test('derived fields are not stored', () => {
    const s = createEditStore(i, 'k', mem);
    s.save({ lng: 'de', ns: 'common', key: 'n.b', value: 'B2' });
    expect(stored().find((r) => r.key === 'a')).toEqual({
      lng: 'de',
      ns: 'common',
      key: 'a',
      value: 'Mine',
      original: 'OLD',
      updatedAt: 1,
    });
  });

  test('revert restores the current source text, not the outdated original', () => {
    const s = createEditStore(i, 'k', mem);
    s.revert('de', 'common', 'a');
    expect(i.getResource('de', 'common', 'a')).toBe('A');
  });

  test('discardAll restores the current source text', () => {
    createEditStore(i, 'k', mem).discardAll();
    expect(i.getResource('de', 'common', 'a')).toBe('A');
  });

  test('revert removes a key that no longer exists in the source', () => {
    persisted({ lng: 'de', ns: 'common', key: 'gone', value: 'Mine', original: 'OLD' });
    const s = createEditStore(i, 'k', mem);
    expect(s.get('de', 'common', 'gone')?.stale).toBe(true);
    s.revert('de', 'common', 'gone');
    expect(i.getResource('de', 'common', 'gone')).toBeUndefined();
  });

  test('saving again accepts the current source as the new original', () => {
    const s = createEditStore(i, 'k', mem);
    s.save({ lng: 'de', ns: 'common', key: 'a', value: 'Mine 2' });
    expect(s.get('de', 'common', 'a')).toMatchObject({ original: 'A', stale: false });
    expect(stored()[0]).toMatchObject({ value: 'Mine 2', original: 'A' });
  });

  test('stay stale when i18next emits "added" and then "loaded"', () => {
    persisted({ lng: 'fr', ns: 'common', key: 'a', value: 'Mine fr', original: 'OLD' });
    const s = createEditStore(i, 'k', mem);
    i.addResourceBundle('fr', 'common', { a: 'New' });
    i.emit('loaded', { fr: { common: true } });
    expect(s.get('fr', 'common', 'a')).toMatchObject({ stale: true, source: 'New' });
  });
});

describe('hasOnlyEdits', () => {
  test('is true for a bundle that exists only because of an edit, until the real one loads', () => {
    const s = createEditStore(i, 'k', mem);
    s.save({ lng: 'fr', ns: 'common', key: 'a', value: 'Un' });
    expect(i.hasResourceBundle('fr', 'common')).toBe(true);
    expect(s.hasOnlyEdits('fr', 'common')).toBe(true);
    i.addResourceBundle('fr', 'common', { a: 'x', b: 'y' });
    expect(s.hasOnlyEdits('fr', 'common')).toBe(false);
  });

  test('is false for a bundle the app loaded', () => {
    const s = createEditStore(i, 'k', mem);
    s.save({ lng: 'de', ns: 'common', key: 'a', value: 'AA' });
    expect(s.hasOnlyEdits('de', 'common')).toBe(false);
  });
});

test('discardAll returns the texts that are shown again', () => {
  const s = createEditStore(i, 'k', mem);
  s.save({ lng: 'de', ns: 'common', key: 'a', value: 'X' });
  s.save({ lng: 'de', ns: 'common', key: 'only', value: 'Y', fallbackLng: 'en' });
  expect(s.discardAll()).toEqual([
    { lng: 'de', ns: 'common', key: 'a', value: 'A' },
    { lng: 'de', ns: 'common', key: 'only', value: undefined },
  ]);
});

test('edits and reverts from another tab are reported', () => {
  const s = createEditStore(i, 'k', mem);
  const seen: unknown[] = [];
  s.onRemoteEdits((edits) => seen.push(...edits));
  const storageEvent = () => window.dispatchEvent(new StorageEvent('storage', { key: 'k:edits' }));
  persisted({ lng: 'de', ns: 'common', key: 'a', value: 'Remote', original: 'A' });
  storageEvent();
  storageEvent();
  persisted();
  storageEvent();
  expect(seen).toEqual([
    { lng: 'de', ns: 'common', key: 'a', value: 'Remote' },
    { lng: 'de', ns: 'common', key: 'a', value: 'A' },
  ]);
  s.dispose();
});

describe('stores of one page that share their local changes', () => {
  const instance = async () => {
    const t = i18next.createInstance();
    await t.init({ lng: 'de', resources: { de: { common: { a: 'A', b: 'B' } } } });
    return t;
  };
  const edit = (key: string, value: string) => ({ lng: 'de', ns: 'common', key, value });
  const values = (s: ReturnType<typeof createEditStore>) =>
    s.list().map((record) => [record.key, record.value]);

  test.each([
    ['no', () => undefined],
    ['unreadable', throwingStorage],
    [
      'full',
      () => {
        const full = flakyStorage();
        full.failWrites = true;
        return full;
      },
    ],
  ])('sync adopts saves and reverts with %s storage', async (_kind, makeStorage) => {
    const [storage, changes] = [makeStorage(), createLocalChanges()];
    const [ia, ib] = [await instance(), await instance()];
    const a = createEditStore(ia, 'k', storage, changes);
    const b = createEditStore(ib, 'k', storage, changes);
    a.save(edit('a', 'A1'));
    b.sync();
    b.save(edit('b', 'B1'));
    a.sync();
    expect(values(a)).toEqual(values(b));
    expect(values(a)).toHaveLength(2);
    expect(ib.getResource('de', 'common', 'a')).toBe('A1');

    const joining = createEditStore(await instance(), 'k', storage, changes);
    expect(values(joining)).toHaveLength(2);

    b.revert('de', 'common', 'a');
    a.sync();
    expect(values(a)).toEqual([['b', 'B1']]);
    expect(ia.getResource('de', 'common', 'a')).toBe('A');
    [a, b, joining].forEach((s) => s.dispose());
  });

  test('a later successful write stores the changes of both', async () => {
    const [storage, changes] = [flakyStorage(), createLocalChanges()];
    const a = createEditStore(await instance(), 'k', storage, changes);
    const b = createEditStore(await instance(), 'k', storage, changes);
    storage.failWrites = true;
    a.save(edit('a', 'A1'));
    b.sync();
    expect([a.persistent, b.persistent]).toEqual([false, false]);
    storage.failWrites = false;
    b.save(edit('b', 'B1'));
    a.sync();
    expect([a.persistent, b.persistent]).toEqual([true, true]);
    expect(values(a)).toHaveLength(2);
    expect(JSON.parse(storage.getItem('k:edits')!)).toHaveLength(2);
    a.dispose();
    b.dispose();
  });
});

test('instances with separate storage keys keep their own edits of the same key', async () => {
  const other = i18next.createInstance();
  await other.init({ lng: 'de', resources: { de: { common: { a: 'B' } } } });
  const s = createEditStore(i, 'k', mem);
  const otherStore = createEditStore(other, 'k2', mem);
  s.save({ lng: 'de', ns: 'common', key: 'a', value: 'A2' });
  otherStore.save({ lng: 'de', ns: 'common', key: 'a', value: 'B2' });
  // i18next reports a namespace again when the slower ones of the same load arrive.
  i.emit('loaded', { de: { common: true } });
  expect(stored()).toHaveLength(1);
  expect(i.t('a')).toBe('A2');
  s.dispose();
  otherStore.dispose();
});
