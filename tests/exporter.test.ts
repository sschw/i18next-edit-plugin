import i18next, { type BackendModule, type i18n } from 'i18next';
import { createEditStore, type EditStore } from '../src/editor/edits';
import { buildFile, listChangedFiles } from '../src/editor/exporter';
import { fillTemplate } from '../src/editor/template';
import { opts } from './helpers/options';
import { fakeStorage } from './helpers/storage';

let i: i18n;
let store: EditStore;

const files: Record<string, string> = {
  'de/common':
    '{\n  "404": "Nicht gefunden",\n  "nav": {\n    "home": "Start"\n  },\n  "a": "1",\n  "c": "3"\n}\n',
  'en/common':
    '{\n  "404": "Not found",\n  "nav": {\n    "home": "Home"\n  },\n  "a": "1",\n  "b": "2",\n  "c": "3",\n  "x": {\n    "y": "Y"\n  }\n}\n',
};
const loadSource = async (lng: string, ns: string) => files[`${lng}/${ns}`] ?? null;

beforeEach(async () => {
  i = i18next.createInstance();
  await i.init({
    lng: 'de',
    fallbackLng: 'en',
    ns: ['common', 'cart'],
    defaultNS: 'common',
    resources: {
      de: { common: JSON.parse(files['de/common']!), cart: {} },
      en: { common: JSON.parse(files['en/common']!), cart: { t: 'T' } },
    },
  });
  store = createEditStore(i, 'k', fakeStorage());
});

test('fillTemplate', () => {
  expect(fillTemplate('{{lng}}/{{ns}}.json', 'de', 'common')).toBe('de/common.json');
  expect(fillTemplate('{{ ns }}.{{lng}}.json', 'de', 'common')).toBe('common.de.json');
});

test('builds drop-in file: only edited value changes', async () => {
  store.save({ lng: 'de', ns: 'common', key: 'nav.home', value: 'Startseite' });
  const f = await buildFile(i, store, 'de', 'common', opts({ loadSource }));
  expect(f.content).toBe(files['de/common']!.replace('"Start"', '"Startseite"'));
  expect(f).toMatchObject({
    lng: 'de',
    ns: 'common',
    path: 'de/common.json',
    fileName: 'de-common.json',
    approximate: false,
  });
});

test('edits equal to the original are not written', async () => {
  store.save({ lng: 'de', ns: 'common', key: 'a', value: '1' });
  const f = await buildFile(i, store, 'de', 'common', opts({ loadSource }));
  expect(f.content).toBe(files['de/common']);
});

test('new key from fallback is placed by fallback file order', async () => {
  store.save({ lng: 'de', ns: 'common', key: 'b', value: 'zwei', fallbackLng: 'en' });
  const f = await buildFile(i, store, 'de', 'common', opts({ loadSource }));
  expect(f.content).toBe(files['de/common']!.replace('"a": "1",\n', '"a": "1",\n  "b": "zwei",\n'));
});

test('nested new key follows fallback nesting structure and position', async () => {
  store.save({ lng: 'de', ns: 'common', key: 'x.y', value: 'Ypsilon', fallbackLng: 'en' });
  const f = await buildFile(i, store, 'de', 'common', opts({ loadSource }));
  const parsed = JSON.parse(f.content);
  expect(parsed.x).toEqual({ y: 'Ypsilon' });
  expect(Object.keys(parsed)).toEqual(['404', 'nav', 'a', 'c', 'x']);
});

test('missing key without fallback info uses the next language for reference', async () => {
  store.save({ lng: 'de', ns: 'common', key: 'b', value: 'zwei' });
  const f = await buildFile(i, store, 'de', 'common', opts({ loadSource }));
  expect(Object.keys(JSON.parse(f.content))).toEqual(['404', 'nav', 'a', 'b', 'c']);
});

test('file that does not exist yet is created from scratch', async () => {
  store.save({ lng: 'de', ns: 'cart', key: 't', value: 'Tt', fallbackLng: 'en' });
  const f = await buildFile(i, store, 'de', 'cart', opts({ loadSource }));
  expect(f.content).toBe('{\n  "t": "Tt"\n}\n');
});

test('sortKeys sorts output', async () => {
  store.save({ lng: 'de', ns: 'common', key: 'b', value: 'zwei', fallbackLng: 'en' });
  const f = await buildFile(i, store, 'de', 'common', opts({ loadSource, sortKeys: true }));
  expect(Object.keys(JSON.parse(f.content))).toEqual(['404', 'a', 'b', 'c', 'nav']);
});

test('approximate propagated from source', async () => {
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  const f = await buildFile(i, store, 'de', 'common', opts());
  expect(f.approximate).toBe(true);
  expect(JSON.parse(f.content).a).toBe('eins');
});

test('keySeparator false writes flat keys', async () => {
  const j = i18next.createInstance();
  await j.init({ lng: 'de', keySeparator: false, resources: { de: { common: { 'a.b': 'x' } } } });
  const s = createEditStore(j, 'k2', fakeStorage());
  s.save({ lng: 'de', ns: 'common', key: 'a.b', value: 'y' });
  const f = await buildFile(
    j,
    s,
    'de',
    'common',
    opts({ loadSource: async () => '{\n  "a.b": "x"\n}\n' }),
  );
  expect(f.content).toBe('{\n  "a.b": "y"\n}\n');
});

test('custom filePath and fileName templates', async () => {
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  const f = await buildFile(
    i,
    store,
    'de',
    'common',
    opts({ loadSource, filePath: 'locales/{{lng}}/{{ns}}.json', fileName: '{{ns}}_{{lng}}.json' }),
  );
  expect(f).toMatchObject({ path: 'locales/de/common.json', fileName: 'common_de.json' });
});

test('listChangedFiles groups and counts', () => {
  store.save({ lng: 'en', ns: 'cart', key: 't', value: 'TT' });
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  store.save({ lng: 'de', ns: 'common', key: 'nav.home', value: 'Heim' });
  store.save({ lng: 'de', ns: 'common', key: 'c', value: '3' });
  expect(listChangedFiles(store)).toEqual([
    { lng: 'de', ns: 'common', changes: 2, stale: 0 },
    { lng: 'en', ns: 'cart', changes: 1, stale: 0 },
  ]);
});

test('edit of an array element (returnObjects leaf) is exported', async () => {
  const raw = '{\n  "features": [\n    "Fast",\n    "Small"\n  ]\n}\n';
  const j = i18next.createInstance();
  await j.init({ lng: 'de', resources: { de: { common: JSON.parse(raw) } } });
  const s = createEditStore(j, 'k3', fakeStorage());
  s.save({ lng: 'de', ns: 'common', key: 'features.0', value: 'Schnell' });
  const f = await buildFile(j, s, 'de', 'common', opts({ loadSource: async () => raw }));
  expect(f.content).toBe(raw.replace('"Fast"', '"Schnell"'));
  expect(f.skipped).toEqual([]);
});

test('an edit that cannot be written is skipped and reported; other edits still export', async () => {
  // "a" is a string in the file, so "a.deeper" cannot be created inside it.
  store.save({ lng: 'de', ns: 'common', key: 'a.deeper.x', value: 'nope' });
  store.save({ lng: 'de', ns: 'common', key: 'nav.home', value: 'Heim' });
  const f = await buildFile(
    i,
    store,
    'de',
    'common',
    opts({ loadSource: async () => '{\n  "a": "1",\n  "nav": {\n    "home": "Start"\n  }\n}\n' }),
  );
  expect(JSON.parse(f.content).nav.home).toBe('Heim');
  expect(f.skipped).toEqual(['a.deeper.x']);
});

test('array element from a fallback language is skipped when the target lacks the array', async () => {
  const sources: Record<string, string> = {
    de: '{\n  "a": "1"\n}\n',
    en: '{\n  "a": "1",\n  "features": ["one", "two", "three"]\n}\n',
  };
  store.save({ lng: 'de', ns: 'common', key: 'features.1', value: 'zwei', fallbackLng: 'en' });
  const f = await buildFile(
    i,
    store,
    'de',
    'common',
    opts({ loadSource: async (lng) => sources[lng] ?? null }),
  );
  expect(f.skipped).toEqual(['features.1']);
  expect(f.content).toBe(sources.de);
});

test('a source starting with a byte-order mark is used and the mark is kept', async () => {
  const raw = '\uFEFF{\n  "a": "1"\n}\n';
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  const f = await buildFile(i, store, 'de', 'common', opts({ loadSource: async () => raw }));
  expect(f.approximate).toBe(false);
  expect(f.content).toBe('\uFEFF{\n  "a": "eins"\n}\n');
});

describe('a namespace this tab has not loaded', () => {
  const cart = { x: 'X', y: 'Y', z: 'Z' };
  type Read = (lng: string, ns: string, done: (error: unknown, data: unknown) => void) => void;

  /** An app with a backend that has no `loadPath`, like i18next-resources-to-backend. */
  async function lazyApp(read: Read, edit: Record<string, unknown>) {
    const j = i18next.createInstance();
    await j
      .use({ type: 'backend', init() {}, read } as unknown as BackendModule)
      .init({ lng: 'de', fallbackLng: false, ns: ['common'], defaultNS: 'common' });
    const record = { lng: 'de', ns: 'cart', key: 'x', value: 'X neu', updatedAt: 1, ...edit };
    const s = createEditStore(j, 'k', fakeStorage({ 'k:edits': JSON.stringify([record]) }));
    return { j, s };
  }
  const working: Read = (_lng, ns, done) => done(null, ns === 'cart' ? { ...cart } : { a: '1' });
  const failing: Read = (_lng, ns, done) =>
    ns === 'cart' ? done(new Error('offline'), null) : done(null, { a: '1' });

  test('is loaded first, so the export keeps every key', async () => {
    const { j, s } = await lazyApp(working, { original: 'X' });
    const f = await buildFile(j, s, 'de', 'cart', opts());
    expect(JSON.parse(f.content)).toEqual({ x: 'X neu', y: 'Y', z: 'Z' });
    expect(f.editsOnly).toBe(false);
  });

  test('is loaded even when a saved edit already created a partial bundle', async () => {
    const { j, s } = await lazyApp(working, { original: 'X' });
    s.save({ lng: 'de', ns: 'cart', key: 'fresh', value: 'Neu' });
    const f = await buildFile(j, s, 'de', 'cart', opts());
    expect(JSON.parse(f.content)).toEqual({ x: 'X neu', y: 'Y', z: 'Z', fresh: 'Neu' });
  });

  test('is not exported when it cannot be loaded but is known to have had content', async () => {
    const { j, s } = await lazyApp(failing, { original: 'X' });
    await expect(buildFile(j, s, 'de', 'cart', opts())).rejects.toThrow(
      'The original file de/cart.json could not be loaded',
    );
    // Applying the edit after the failed load must not make a second attempt look complete.
    await expect(buildFile(j, s, 'de', 'cart', opts())).rejects.toThrow('could not be loaded');
  });

  test('is exported as edits-only when it may be a new file', async () => {
    const { j, s } = await lazyApp(failing, {});
    const f = await buildFile(j, s, 'de', 'cart', opts());
    expect(JSON.parse(f.content)).toEqual({ x: 'X neu' });
    expect(f.editsOnly).toBe(true);
  });

  test('is not flagged when loadSource confirms that the file is new', async () => {
    const { j, s } = await lazyApp(failing, {});
    const f = await buildFile(j, s, 'de', 'cart', opts({ loadSource: async () => null }));
    expect(f.editsOnly).toBe(false);
  });
});
