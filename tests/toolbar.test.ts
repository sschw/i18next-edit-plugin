import i18next, { type i18n, type InitOptions } from 'i18next';
import { createEditStore, type AppliedEdit, type EditStore } from '../src/editor/edits';
import { createShadowRoot } from '../src/editor/ui/root';
import { createToolbar, languageList, type EditorToolbar } from '../src/editor/ui/toolbar';
import type { ResolvedOptions } from '../src/types';
import { opts } from './helpers/options';
import { fakeStorage, throwingStorage } from './helpers/storage';

vi.mock('../src/editor/download', () => ({
  downloadText: vi.fn(),
  downloadZip: vi.fn(),
}));
import { downloadText, downloadZip } from '../src/editor/download';

const files: Record<string, string> = {
  'de/common': '{\n  "a": "1",\n  "b": "2",\n  "c": "3"\n}\n',
  'en/cart': '{\n  "t": "T"\n}\n',
};
const loadSource = async (lng: string, ns: string) => files[`${lng}/${ns}`] ?? null;

let i: i18n;
let store: EditStore;
let session: Storage;
let positionStorage: Storage;
let root: ShadowRoot;
let host: HTMLElement;
let tb: EditorToolbar;
let showEdits: ReturnType<typeof vi.fn<(edits: AppliedEdit[]) => void>>;

async function inst(init: InitOptions = {}) {
  const x = i18next.createInstance();
  await x.init({
    lng: 'de',
    fallbackLng: 'en',
    supportedLngs: ['de', 'en', 'cimode'],
    ns: ['common', 'cart'],
    defaultNS: 'common',
    resources: { de: { common: { a: '1', b: '2', c: '3' } }, en: { cart: { t: 'T' } } },
    ...init,
  });
  return x;
}

function setup(o: { session?: Storage; storage?: Storage; options?: ResolvedOptions } = {}) {
  session = o.session ?? fakeStorage();
  store = createEditStore(i, 'k', o.storage ?? fakeStorage());
  ({ root, host } = createShadowRoot(document));
  positionStorage = fakeStorage();
  showEdits = vi.fn<(edits: AppliedEdit[]) => void>();
  tb = createToolbar({
    root,
    i18n: i,
    store,
    options: o.options ?? opts({ loadSource }),
    showEdits,
    session,
    storage: positionStorage,
  });
}

const part = (name: string) => root.querySelector<HTMLElement>(`[data-part="${name}"]`);
const parts = (name: string) => [...root.querySelectorAll<HTMLElement>(`[data-part="${name}"]`)];
const click = (name: string) => part(name)!.click();

beforeEach(async () => {
  i = await inst();
  vi.mocked(downloadText).mockClear();
  vi.mocked(downloadZip).mockClear();
});
afterEach(() => {
  tb?.destroy();
  host?.remove();
});

test('root host is marked and appended to body with all:initial reset', () => {
  setup();
  expect(host.hasAttribute('data-i18next-edit-root')).toBe(true);
  expect(host.parentElement).toBe(document.body);
  expect(root.querySelector('style')!.textContent).toContain('all: initial');
});

test('collapsed by default shows only "Edit translations"', () => {
  setup();
  expect(tb.editMode).toBe(false);
  expect(part('toggle')!.textContent).toContain('Edit translations');
  expect(part('lang')).toBeNull();
  expect(part('export')).toBeNull();
  expect(part('exit')).toBeNull();
});

test('click toggle → edit mode with lang, Export, Exit; persists to sessionStorage', () => {
  setup();
  const seen: boolean[] = [];
  tb.onEditModeChange((on) => seen.push(on));
  click('toggle');
  expect(tb.editMode).toBe(true);
  expect(part('toggle')).toBeNull();
  expect(part('lang')).not.toBeNull();
  expect(part('export')!.textContent).toContain('Export');
  expect(part('exit')!.textContent).toBe('Exit');
  expect(session.getItem('i18next-edit:mode')).toBe('edit');
  expect(seen).toEqual([true]);
});

test('restores edit mode from sessionStorage', () => {
  setup({ session: fakeStorage({ 'i18next-edit:mode': 'edit' }) });
  expect(tb.editMode).toBe(true);
});

test('session storage throwing still works', () => {
  setup({ session: throwingStorage() });
  click('toggle');
  expect(tb.editMode).toBe(true);
});

test('Exit returns to collapsed and clears session flag; edits kept', () => {
  setup();
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  click('toggle');
  click('exit');
  expect(tb.editMode).toBe(false);
  expect(session.getItem('i18next-edit:mode')).toBeNull();
  expect(store.list()).toHaveLength(1);
});

test('Alt+E toggles (event.code KeyE)', () => {
  setup();
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', altKey: true, key: '€' }));
  expect(tb.editMode).toBe(true);
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', altKey: true }));
  expect(tb.editMode).toBe(false);
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }));
  expect(tb.editMode).toBe(false);
});

test('languageList: option > supportedLngs minus cimode > store keys', async () => {
  expect(languageList(await inst({ supportedLngs: ['de', 'en', 'cimode'] }))).toEqual(['de', 'en']);
  expect(
    languageList(
      await inst({ supportedLngs: false, resources: { fr: { common: {} }, it: { common: {} } } }),
    ),
  ).toEqual(['fr', 'it']);
  expect(languageList(await inst(), ['en'])).toEqual(['en']);
});

test('language select calls changeLanguage and follows languageChanged', async () => {
  setup();
  click('toggle');
  const select = part('lang') as HTMLSelectElement;
  expect([...select.options].map((o) => o.value)).toEqual(['de', 'en']);
  expect(select.value).toBe('de');
  select.value = 'en';
  select.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(i.language).toBe('en'));
  await i.changeLanguage('de');
  expect((part('lang') as HTMLSelectElement).value).toBe('de');
});

test('language select shows a chosen language that has no translations yet', async () => {
  i = await inst({ supportedLngs: ['de', 'en', 'fr'] });
  setup();
  click('toggle');
  await i.changeLanguage('fr');
  expect(i.resolvedLanguage).not.toBe('fr');
  expect((part('lang') as HTMLSelectElement).value).toBe('fr');
});

test('language select shows the resolved language when the exact one is not offered', async () => {
  i = await inst({ lng: 'de-CH', supportedLngs: ['de', 'en'], nonExplicitSupportedLngs: true });
  setup();
  click('toggle');
  expect((part('lang') as HTMLSelectElement).value).toBe('de');
});

test('badge shows change count in both states; hidden at 0', () => {
  setup();
  expect(part('badge')).toBeNull();
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  store.save({ lng: 'de', ns: 'common', key: 'b', value: 'zwei' });
  expect(part('badge')!.textContent).toBe('2');
  click('toggle');
  expect(part('export')!.querySelector('[data-part="badge"]')!.textContent).toBe('2');
});

test('export menu lists changed files with Download', async () => {
  setup();
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  store.save({ lng: 'de', ns: 'common', key: 'b', value: 'zwei' });
  store.save({ lng: 'de', ns: 'common', key: 'c', value: 'drei' });
  click('toggle');
  click('export');
  expect(part('menu')!.hidden).toBe(false);
  const rows = parts('file-row');
  expect(rows).toHaveLength(1);
  expect(rows[0]!.textContent).toContain('de/common.json — 3 changes');
  rows[0]!.querySelector<HTMLElement>('[data-part="download"]')!.click();
  await vi.waitFor(() => expect(downloadText).toHaveBeenCalled());
  expect(vi.mocked(downloadText).mock.calls[0]![0]).toBe('de-common.json');
  expect(JSON.parse(vi.mocked(downloadText).mock.calls[0]![1])).toEqual({
    a: 'eins',
    b: 'zwei',
    c: 'drei',
  });
  expect(part('download-all')).toBeNull();
});

test('singular change label', () => {
  setup();
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  click('toggle');
  click('export');
  expect(parts('file-row')[0]!.textContent).toContain('de/common.json — 1 change');
});

test('"Download all (.zip)" only when >1 file', async () => {
  setup();
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  store.save({ lng: 'en', ns: 'cart', key: 't', value: 'TT' });
  click('toggle');
  click('export');
  expect(part('download-all')!.textContent).toBe('Download all (.zip)');
  click('download-all');
  await vi.waitFor(() => expect(downloadZip).toHaveBeenCalled());
  const [name, zipped] = vi.mocked(downloadZip).mock.calls[0]!;
  expect(name).toBe('translations.zip');
  expect(zipped.map((f) => f.path)).toEqual(['de/common.json', 'en/cart.json']);
});

test('empty export menu shows "No changes yet"', () => {
  setup();
  click('toggle');
  click('export');
  expect(part('menu')!.textContent).toContain('No changes yet');
  expect(part('discard')).toBeNull();
});

test('approximate notice shown after building from memory', async () => {
  session = fakeStorage();
  store = createEditStore(i, 'k', fakeStorage());
  ({ root, host } = createShadowRoot(document));
  tb = createToolbar({ root, i18n: i, store, options: opts(), showEdits, session });
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  click('toggle');
  click('export');
  parts('download')[0]!.click();
  await vi.waitFor(() =>
    expect(part('approx-notice')?.textContent).toBe(
      'Rebuilt from loaded translations – order of number-like keys may differ.',
    ),
  );
});

test('discard asks confirm with exact copy and clears store', () => {
  setup();
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  store.save({ lng: 'de', ns: 'common', key: 'b', value: 'zwei' });
  click('toggle');
  click('export');
  const c = vi.fn(() => true);
  vi.stubGlobal('confirm', c);
  click('discard');
  expect(c).toHaveBeenCalledWith('Discard all 2 edits? This cannot be undone.');
  expect(store.list()).toEqual([]);
  expect(showEdits).toHaveBeenCalledWith([
    { lng: 'de', ns: 'common', key: 'a', value: '1' },
    { lng: 'de', ns: 'common', key: 'b', value: '2' },
  ]);
  vi.unstubAllGlobals();
});

test('discard cancelled keeps edits', () => {
  setup();
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  click('toggle');
  click('export');
  const c = vi.fn(() => false);
  vi.stubGlobal('confirm', c);
  click('discard');
  expect(store.list()).toHaveLength(1);
  vi.unstubAllGlobals();
});

test('storage warning shown when store.persistent is false', () => {
  setup({ storage: throwingStorage() });
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  click('toggle');
  click('export');
  expect(part('storage-warning')!.textContent).toBe(
    "Edits can't be saved in this browser (storage unavailable). They will be lost on reload.",
  );
});

test('stale edits flagged per file', () => {
  const storage = fakeStorage({
    'k:edits': JSON.stringify([
      { lng: 'de', ns: 'common', key: 'a', value: 'eins', original: 'OLD', updatedAt: 1 },
    ]),
  });
  setup({ storage });
  click('toggle');
  click('export');
  expect(parts('file-row')[0]!.textContent).toContain('Source changed since this edit');
});

test('destroy removes the toolbar and key listener', () => {
  setup();
  tb.destroy();
  expect(part('toggle')).toBeNull();
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', altKey: true }));
  expect(tb.editMode).toBe(false);
});

test('export failures are shown in the menu, not only in the console', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  session = fakeStorage();
  store = createEditStore(i, 'k', fakeStorage());
  ({ root, host } = createShadowRoot(document));
  tb = createToolbar({
    root,
    i18n: i,
    store,
    options: opts({ loadSource: async () => '{"a": "1"}', filePath: '{{lng}}/{{ns}}.json' }),
    showEdits,
    session,
  });
  store.save({ lng: 'de', ns: 'common', key: 'a.deeper.x', value: 'nope' });
  click('toggle');
  click('export');
  parts('download')[0]!.click();
  await vi.waitFor(() =>
    expect(part('skipped')?.textContent).toBe('Not included (could not be written): a.deeper.x'),
  );
  err.mockRestore();
});

test('a failing export shows an error in the menu', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(downloadText).mockImplementationOnce(() => {
    throw new Error('boom');
  });
  setup();
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  click('toggle');
  click('export');
  parts('download')[0]!.click();
  await vi.waitFor(() => expect(part('export-error')?.textContent).toBe('Export failed: boom'));
  err.mockRestore();
});

test('Alt+E typed inside a text field does not toggle and is not swallowed', () => {
  setup();
  click('toggle');
  const appInput = document.createElement('input');
  document.body.append(appInput);
  const e1 = new KeyboardEvent('keydown', {
    code: 'KeyE',
    altKey: true,
    key: 'Dead',
    bubbles: true,
    cancelable: true,
    composed: true,
  });
  appInput.dispatchEvent(e1);
  expect(tb.editMode).toBe(true);
  expect(e1.defaultPrevented).toBe(false);
  const textarea = document.createElement('textarea');
  root.append(textarea);
  const e2 = new KeyboardEvent('keydown', {
    code: 'KeyE',
    altKey: true,
    key: '€',
    bubbles: true,
    cancelable: true,
    composed: true,
  });
  textarea.dispatchEvent(e2);
  expect(tb.editMode).toBe(true);
  expect(e2.defaultPrevented).toBe(false);
  appInput.remove();
});

test('keyboard events inside the editor UI do not reach the page', () => {
  setup();
  click('toggle');
  const pageKeys = vi.fn();
  document.addEventListener('keydown', pageKeys);
  document.addEventListener('keyup', pageKeys);
  const select = part('lang')!;
  for (const type of ['keydown', 'keyup']) {
    select.dispatchEvent(new KeyboardEvent(type, { key: 's', bubbles: true, composed: true }));
  }
  expect(pageKeys).not.toHaveBeenCalled();
  document.removeEventListener('keydown', pageKeys);
  document.removeEventListener('keyup', pageKeys);
});

test('drag handle is shown in both states and the position is stored per storageKey', () => {
  setup();
  expect(part('drag-handle')).not.toBeNull();
  expect(part('drag-handle')!.getAttribute('aria-label')).toBe('Move toolbar');
  click('toggle');
  expect(part('drag-handle')).not.toBeNull();
  part('drag-handle')!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
  );
  expect(positionStorage.setItem).toHaveBeenCalledWith('i18next-edit:position', expect.any(String));
});

test('the toolbar is painted above the hover outline', () => {
  setup();
  const css = root.querySelector('style')!.textContent!;
  const zIndex = (selector: string) =>
    Number(new RegExp(`\\n${selector} \\{[^}]*z-index: (\\d+)`).exec(css)?.[1]);
  expect(zIndex('\\.toolbar')).toBeGreaterThan(zIndex('\\.outline'));
});

test('an export that holds only the edited keys says so', async () => {
  files['de/cart'] = 'not json';
  setup();
  store.save({ lng: 'de', ns: 'cart', key: 'neu', value: 'Neu' });
  click('toggle');
  click('export');
  click('download');
  await vi.waitFor(() =>
    expect(part('edits-only')?.textContent).toBe(
      'The original file was not found. This file has only your edits: do not replace an existing file with it.',
    ),
  );
  expect(downloadText).toHaveBeenCalled();
  delete files['de/cart'];
});

describe('two i18next instances', () => {
  let shared: Storage;
  let other: i18n;
  let otherStore: EditStore;
  const otherFiles = '{\n  "o": "O"\n}\n';

  async function setupTwo(storageKey = 'i18next-edit') {
    shared = fakeStorage();
    setup({ storage: shared });
    other = await inst({
      ns: ['other'],
      defaultNS: 'other',
      supportedLngs: ['de', 'fr'],
      resources: { de: { other: { o: 'O' } } },
    });
    otherStore = createEditStore(other, storageKey === 'i18next-edit' ? 'k' : 'k2', shared);
    tb.addContext({
      i18n: other,
      store: otherStore,
      options: opts({ loadSource: async () => otherFiles, storageKey }),
      showEdits: vi.fn(),
    });
    click('toggle');
  }

  test('the menu lists the edits of both, each once', async () => {
    await setupTwo();
    store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
    // Saving merges what is stored, so the second store now also knows the first edit.
    otherStore.save({ lng: 'de', ns: 'other', key: 'o', value: 'Oh' });
    expect(otherStore.list()).toHaveLength(2);
    click('export');
    expect(parts('file-row').map((row) => row.textContent)).toEqual([
      'de/common.json — 1 changeDownload',
      'de/other.json — 1 changeDownload',
    ]);
    expect(part('badge')!.textContent).toBe('2');
  });

  test('an edit reverted in its own instance is gone from the menu', async () => {
    await setupTwo();
    store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
    otherStore.save({ lng: 'de', ns: 'other', key: 'o', value: 'Oh' });
    store.revert('de', 'common', 'a');
    expect(part('badge')!.textContent).toBe('1');
  });

  test('each file is built from its own instance', async () => {
    await setupTwo();
    otherStore.save({ lng: 'de', ns: 'other', key: 'o', value: 'Oh' });
    click('export');
    click('download');
    await vi.waitFor(() => expect(downloadText).toHaveBeenCalled());
    expect(vi.mocked(downloadText).mock.calls[0]).toEqual([
      'de-other.json',
      otherFiles.replace('"O"', '"Oh"'),
    ]);
  });

  test('the language switch follows an instance that replaces the shown one', async () => {
    shared = fakeStorage();
    setup({ storage: shared });
    await i.changeLanguage('de');
    const replacement = await inst({ lng: 'en' });
    const add = (instance: i18n) =>
      tb.addContext({
        i18n: instance,
        store: createEditStore(instance, 'k', shared),
        options: opts(),
        showEdits: vi.fn(),
      });
    add(replacement);
    click('toggle');
    const select = () => part('lang') as HTMLSelectElement;
    expect(select().value).toBe('en');

    select().value = 'de';
    select().dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(replacement.language).toBe('de'));
    // Still the replacement: the app no longer changes the language of the old instance.
    await replacement.changeLanguage('en');
    expect(select().value).toBe('en');

    add(await inst({ lng: 'de', ns: ['widget'], defaultNS: 'widget' }));
    expect(select().value).toBe('en');
  });

  describe('that load the same namespace', () => {
    const exportFile = async (loadSource?: Partial<Record<'first' | 'second', string>>) => {
      shared = fakeStorage();
      const source = (text?: string) => (text ? { loadSource: async () => text } : {});
      setup({ storage: shared, options: opts(source(loadSource?.first)) });
      other = await inst({ resources: { de: { common: { a: 'A', added: 'Neu' } } } });
      otherStore = createEditStore(other, 'k', shared);
      tb.addContext({
        i18n: other,
        store: otherStore,
        options: opts(source(loadSource?.second)),
        showEdits: vi.fn(),
      });
      otherStore.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
      store.sync();
      click('toggle');
      click('export');
      expect(parts('file-row')).toHaveLength(1);
      click('download');
      await vi.waitFor(() => expect(downloadText).toHaveBeenCalled());
      return vi.mocked(downloadText).mock.calls[0]![1];
    };

    test('the file comes from the newest one, as it may have replaced the other', async () => {
      expect(JSON.parse(await exportFile())).toEqual({ a: 'eins', added: 'Neu' });
    });
    test('an original file is preferred to rebuilding it from memory', async () => {
      const first = '{\n    "a": "A",\n    "z": "Z"\n}\n';
      expect(await exportFile({ first })).toBe(first.replace('"A"', '"eins"'));
    });
    test('the original file of the newest one is used first', async () => {
      const file = await exportFile({ first: '{"a":"A"}', second: '{"a":"A","new":"1"}' });
      expect(file).toBe('{"a":"eins","new":"1"}');
    });
  });

  test('files with the same path both end up in the zip', async () => {
    await setupTwo('second');
    other.addResourceBundle('de', 'common', { a: 'andere' });
    store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
    otherStore.save({ lng: 'de', ns: 'common', key: 'a', value: 'zwei' });
    click('export');
    click('download-all');
    await vi.waitFor(() => expect(downloadZip).toHaveBeenCalled());
    const zipped = vi.mocked(downloadZip).mock.calls[0]![1].map((file) => file.path);
    expect(zipped).toEqual(['de/common.json', 'de/common (2).json']);
  });

  test('discard clears both', async () => {
    await setupTwo();
    store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
    otherStore.save({ lng: 'de', ns: 'other', key: 'o', value: 'Oh' });
    click('export');
    const confirm = vi.fn(() => true);
    vi.stubGlobal('confirm', confirm);
    click('discard');
    vi.unstubAllGlobals();
    expect(confirm).toHaveBeenCalledWith('Discard all 2 edits? This cannot be undone.');
    expect(JSON.parse(shared.getItem('k:edits')!)).toEqual([]);
    expect(part('badge')).toBeNull();
  });

  test('the language switch offers the languages of both and changes those that have it', async () => {
    await setupTwo();
    const select = part('lang') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['de', 'en', 'fr']);
    select.value = 'fr';
    select.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(other.language).toBe('fr'));
    expect(i.language).toBe('de');
  });

  test('the language switch shows the chosen language, so it can be changed back', async () => {
    i = await inst({ supportedLngs: ['de', 'en'] });
    await setupTwo();
    const choose = (lng: string) => {
      const select = part('lang') as HTMLSelectElement;
      select.value = lng;
      select.dispatchEvent(new Event('change'));
    };
    choose('fr');
    await vi.waitFor(() => expect(other.language).toBe('fr'));
    expect((part('lang') as HTMLSelectElement).value).toBe('fr');
    choose('de');
    await vi.waitFor(() => expect(other.language).toBe('de'));
    expect((part('lang') as HTMLSelectElement).value).toBe('de');
  });

  describe('an edit whose namespace is not loaded on this page', () => {
    const edit = { lng: 'de', ns: 'shop', key: 's', value: 'Neu', updatedAt: 1 };
    const setupUnloaded = async (loadOther: () => Promise<string | null>, original?: string) => {
      shared = fakeStorage();
      shared.setItem('k:edits', JSON.stringify([{ ...edit, original }]));
      setup({ storage: shared });
      other = await inst({ resources: { de: { other: { o: 'O' } } } });
      tb.addContext({
        i18n: other,
        store: createEditStore(other, 'k', shared),
        options: opts({ loadSource: loadOther, filePath: 'second/{{lng}}/{{ns}}.json' }),
        showEdits: vi.fn(),
      });
      click('toggle');
      click('export');
      click('download');
    };

    test('is exported with the instance that has the original', async () => {
      await setupUnloaded(async () => '{\n  "s": "Alt",\n  "z": "Z"\n}\n', 'Alt');
      await vi.waitFor(() => expect(downloadText).toHaveBeenCalled());
      expect(vi.mocked(downloadText).mock.calls[0]![1]).toBe('{\n  "s": "Neu",\n  "z": "Z"\n}\n');
      await vi.waitFor(() =>
        expect(part('file-row')!.textContent).toContain('second/de/shop.json'),
      );
    });
    test.each(['Alt', undefined])(
      'is still complete when the first instance failed to load it (original: %s)',
      async (original) => {
        shared = fakeStorage();
        shared.setItem('k:edits', JSON.stringify([{ ...edit, original }]));
        setup({ storage: shared });
        other = await inst({ resources: { de: { other: { o: 'O' } } } });
        tb.addContext({
          i18n: other,
          store: createEditStore(other, 'k', shared),
          options: opts({ loadSource: async () => '{"s":"Alt","z":"Z"}' }),
          showEdits: vi.fn(),
        });
        // i18next reports `loaded` for failed loads too; the store then applies its edits.
        i.emit('loaded', { de: { shop: true } });
        expect(store.hasOnlyEdits('de', 'shop')).toBe(true);
        click('toggle');
        click('export');
        click('download');
        await vi.waitFor(() => expect(downloadText).toHaveBeenCalled());
        expect(vi.mocked(downloadText).mock.calls[0]![1]).toBe('{"s":"Neu","z":"Z"}');
      },
    );
    test('has a note when one instance could not tell whether the file exists', async () => {
      await setupUnloaded(() => Promise.reject(new Error('offline')));
      await vi.waitFor(() => expect(part('edits-only')).not.toBeNull());
    });
    test('fails when no instance finds an original that must exist', async () => {
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      await setupUnloaded(async () => null, 'Alt');
      await vi.waitFor(() => expect(part('export-error')).not.toBeNull());
      expect(downloadText).not.toHaveBeenCalled();
      err.mockRestore();
    });
  });
});

test('the zip has every file that could be built and names the others', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  const shared = fakeStorage();
  const old = { lng: 'de', ns: 'old', key: 'k', value: 'Neu', original: 'Alt', updatedAt: 1 };
  shared.setItem('k:edits', JSON.stringify([old]));
  setup({ storage: shared });
  store.save({ lng: 'de', ns: 'common', key: 'a', value: 'eins' });
  click('toggle');
  click('export');
  click('download-all');
  await vi.waitFor(() => expect(downloadZip).toHaveBeenCalled());
  expect(vi.mocked(downloadZip).mock.calls[0]![1].map((file) => file.path)).toEqual([
    'de/common.json',
  ]);
  await vi.waitFor(() => expect(part('export-error')!.textContent).toContain('de/old.json'));
  expect(part('export-error')!.textContent).toContain('Not in the zip');
  err.mockRestore();
});

test('no zip is downloaded when no file could be built', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  const shared = fakeStorage();
  const old = (ns: string) => ({
    ...{ lng: 'de', ns, key: 'k', value: 'Neu', original: 'Alt', updatedAt: 1 },
  });
  shared.setItem('k:edits', JSON.stringify([old('old1'), old('old2')]));
  setup({ storage: shared });
  click('toggle');
  click('export');
  click('download-all');
  await vi.waitFor(() => expect(part('export-error')).not.toBeNull());
  expect(downloadZip).not.toHaveBeenCalled();
  err.mockRestore();
});
