import i18next, { type i18n, type InitOptions } from 'i18next';
import { EditPlugin } from '../src/core/plugin';
import { createRegistry } from '../src/core/registry';
import { resolveOptions } from '../src/editor/options';
import { tokenize, strip } from '../src/editor/tokens';
import type { EditPluginOptions, StartEditor } from '../src/types';

const resources = {
  en: {
    translation: {
      a: 'A {{name}}',
      item_one: 'one',
      item_other: '{{count}} items',
      only: 'EN only',
      obj: { x: { y: '1' } },
    },
  },
  de: { translation: { a: 'DE {{name}}', item_one: 'eins', item_other: '{{count}} Dinge' } },
};

type Loader = () => Promise<{ startEditor: StartEditor }>;
const noopLoader: Loader = async () => ({ startEditor: () => {} });

async function make(
  opts: EditPluginOptions,
  loadEditor: Loader = noopLoader,
  init: InitOptions = {},
  registry = createRegistry(),
): Promise<i18n> {
  const i = i18next.createInstance();
  await i.use(EditPlugin(opts, { loadEditor, registry })).init({
    lng: 'de',
    fallbackLng: 'en',
    resources,
    ...init,
  });
  return i;
}

async function makeWithRegistry(opts: EditPluginOptions) {
  const registry = createRegistry();
  const i = await make(opts, noopLoader, {}, registry);
  return { i, registry };
}

const idOf = (out: string) => {
  const tok = tokenize(out)[0];
  if (tok?.type !== 'start') throw new Error('no marker');
  return tok.id;
};

test('disabled: output unchanged, editor not loaded', async () => {
  const loadEditor = vi.fn(noopLoader);
  const i = await make({ enabled: false }, loadEditor);
  expect(i.t('a', { name: 'X' })).toBe('DE X');
  expect(loadEditor).not.toHaveBeenCalled();
  expect(i.options.postProcess ?? []).not.toContain('i18nextEdit');
});

test('enabled: wraps output, strip gives plain value', async () => {
  const i = await make({ enabled: true });
  const out = i.t('a', { name: 'X' });
  expect(out).not.toBe('DE X');
  expect(strip(out)).toBe('DE X');
});

test('registry records exact key, params and requested lng', async () => {
  const { i, registry } = await makeWithRegistry({ enabled: true });
  expect(registry.get(idOf(i.t('item', { count: 3 })))).toMatchObject({
    key: 'item_other',
    ns: 'translation',
    lng: 'de',
    usedLng: 'de',
    params: { count: 3 },
    missing: false,
  });
});

test('fallback language recorded', async () => {
  const { i, registry } = await makeWithRegistry({ enabled: true });
  expect(registry.get(idOf(i.t('only')))).toMatchObject({
    key: 'only',
    lng: 'de',
    usedLng: 'en',
    missing: false,
  });
});

test('missing key flagged', async () => {
  const { i, registry } = await makeWithRegistry({ enabled: true });
  expect(registry.get(idOf(i.t('nope')))).toMatchObject({ key: 'nope', missing: true });
});

test('explicit lng option is recorded as requested language', async () => {
  const { i, registry } = await makeWithRegistry({ enabled: true });
  expect(registry.get(idOf(i.t('a', { lng: 'en', name: 'y' })))).toMatchObject({
    lng: 'en',
    usedLng: 'en',
  });
});

test('keeps existing postProcess entries', async () => {
  const i = await make({ enabled: true }, noopLoader, { postProcess: 'other' });
  expect(i.options.postProcess).toEqual(['other', 'i18nextEdit']);
});

test('returnObjects keeps structure; each leaf is individually marked', async () => {
  const { i, registry } = await makeWithRegistry({ enabled: true });
  const out = i.t('obj', { returnObjects: true }) as unknown as { x: { y: string } };
  expect(Object.keys(out)).toEqual(['x']);
  expect(strip(out.x.y)).toBe('1');
  expect(registry.get(idOf(out.x.y))).toMatchObject({ key: 'obj.x.y' });
});

test('starts editor once with the instance, registry and options', async () => {
  const startEditor = vi.fn();
  const registry = createRegistry();
  const options = { enabled: true, storageKey: 'mine' };
  const i = await make(options, async () => ({ startEditor }), {}, registry);
  await vi.waitFor(() => expect(startEditor).toHaveBeenCalledTimes(1));
  expect(startEditor).toHaveBeenCalledWith(i, registry, options);
});

test('option defaults', () => {
  expect(resolveOptions({ sortKeys: true })).toEqual({
    filePath: '{{lng}}/{{ns}}.json',
    fileName: '{{lng}}-{{ns}}.json',
    storageKey: 'i18next-edit',
    sortKeys: true,
    attributes: ['title', 'placeholder', 'alt', 'aria-label', 'value'],
  });
});

test('editor load failure is logged, translation keeps working', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  const i = await make({ enabled: true }, async () => {
    throw new Error('chunk failed');
  });
  await vi.waitFor(() => expect(err).toHaveBeenCalled());
  expect(strip(i.t('a', { name: 'X' }))).toBe('DE X');
  err.mockRestore();
});

test('the raw default text is recorded', async () => {
  const { i, registry } = await makeWithRegistry({ enabled: true });
  const id = idOf(i.t('nope', { defaultValue: 'Hi {{name}}', name: 'Ana' }));
  expect(registry.get(id)).toMatchObject({ missing: true, defaultValue: 'Hi {{name}}' });
  // <Trans> passes the key itself when it has no default.
  expect(registry.get(idOf(i.t('nope', 'nope')))!.defaultValue).toBeUndefined();
});

describe('language an edit belongs to', () => {
  async function lngOf(key: string, opts: EditPluginOptions, init: InitOptions) {
    const registry = createRegistry();
    const i = await make({ enabled: true, ...opts }, noopLoader, init, registry);
    return registry.get(idOf(i.t(key)))!.lng;
  }

  test('is the chosen language for a key that is missing everywhere', async () => {
    expect(await lngOf('nope', {}, { lng: 'fr', supportedLngs: ['de', 'en', 'fr'] })).toBe('fr');
  });
  test('is the base language for a region the app does not offer', async () => {
    const supportedLngs = ['de', 'en'];
    const init = { lng: 'de-CH', supportedLngs, nonExplicitSupportedLngs: true };
    expect(await lngOf('a', {}, init)).toBe('de');
    expect(await lngOf('a', {}, { lng: 'de-CH' })).toBe('de');
    expect(await lngOf('nope', {}, { lng: 'de-CH' })).toBe('de');
  });
  test('is the region when the app offers it', async () => {
    expect(await lngOf('a', {}, { lng: 'de-CH', supportedLngs: ['de-CH', 'de', 'en'] })).toBe(
      'de-CH',
    );
    expect(await lngOf('a', { languages: ['de-CH', 'de'] }, { lng: 'de-CH' })).toBe('de-CH');
  });
  test('is the region when it has translations', async () => {
    const regional = { ...resources, 'de-CH': { translation: { only: 'CH' } } };
    expect(await lngOf('a', {}, { lng: 'de-CH', resources: regional })).toBe('de-CH');
  });
});

describe('startWhen', () => {
  test('nothing is marked until it resolves; then the app re-renders with markers', async () => {
    let ready!: () => void;
    const startWhen = () => new Promise<void>((resolve) => (ready = resolve));
    const startEditor = vi.fn();
    const i = await make({ enabled: true, startWhen }, async () => ({ startEditor }));
    const changed = vi.fn();
    i.on('languageChanged', changed);
    await new Promise((r) => setTimeout(r, 5));
    expect(i.t('only')).toBe('EN only');
    expect(startEditor).not.toHaveBeenCalled();
    ready();
    await vi.waitFor(() => expect(changed).toHaveBeenCalledWith('de'));
    expect(startEditor).toHaveBeenCalledTimes(1);
    expect(i.t('only')).not.toBe('EN only');
    expect(strip(i.t('only'))).toBe('EN only');
  });

  test.each([
    ['rejection', () => Promise.reject(new Error('nope'))],
    [
      'thrown error',
      () => {
        throw new Error('nope');
      },
    ],
  ])('a %s is logged and leaves the page alone', async (_how, startWhen) => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const startEditor = vi.fn();
    const i = await make({ enabled: true, startWhen }, async () => ({ startEditor }));
    await vi.waitFor(() => expect(err).toHaveBeenCalled());
    expect(startEditor).not.toHaveBeenCalled();
    expect(i.t('only')).toBe('EN only');
    err.mockRestore();
  });
});

test('all instances on a page share one registry, so ids are unique', async () => {
  const seen: unknown[] = [];
  const loadEditor: Loader = async () => ({ startEditor: (_i, registry) => seen.push(registry) });
  for (let n = 0; n < 2; n++) {
    const i = i18next.createInstance();
    await i.use(EditPlugin({ enabled: true }, { loadEditor })).init({ lng: 'de', resources });
  }
  await vi.waitFor(() => expect(seen).toHaveLength(2));
  expect(seen[0]).toBe(seen[1]);
});

test('each instance uses its own post-processor, as i18next 23 keeps them in one global list', async () => {
  const registry = createRegistry();
  const one = await make({ enabled: true }, noopLoader, {}, registry);
  const two = await make({ enabled: true }, noopLoader, {}, registry);
  expect(one.options.postProcess).not.toEqual(two.options.postProcess);
  expect(registry.get(idOf(one.t('only')))!.i18n).toBe(one);
  expect(registry.get(idOf(two.t('only')))!.i18n).toBe(two);
});
