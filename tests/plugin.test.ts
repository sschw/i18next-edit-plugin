import i18next, { type i18n, type InitOptions } from 'i18next';
import { EditPlugin } from '../src/core/plugin';
import { createRegistry } from '../src/core/registry';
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

test('starts editor once with registry and resolved defaults', async () => {
  const startEditor = vi.fn();
  const i = await make({ enabled: true }, async () => ({ startEditor }));
  await vi.waitFor(() => expect(startEditor).toHaveBeenCalledTimes(1));
  expect(startEditor.mock.calls[0]![0]).toBe(i);
  expect(startEditor.mock.calls[0]![2]).toMatchObject({
    queryParam: 'i18n-edit',
    filePath: '{{lng}}/{{ns}}.json',
    fileName: '{{lng}}-{{ns}}.json',
    storageKey: 'i18next-edit',
    sortKeys: false,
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
