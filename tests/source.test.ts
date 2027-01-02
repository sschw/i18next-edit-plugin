import i18next, { type i18n } from 'i18next';
import { createEditStore } from '../src/editor/edits';
import { resolveSource } from '../src/editor/source';
import { fromObject } from '../src/editor/json/document';
import { opts } from './helpers/options';
import { fakeStorage } from './helpers/storage';

const DEFAULT = { indent: '  ', eol: '\n' as const, finalNewline: true };

async function inst(): Promise<i18n> {
  const i = i18next.createInstance();
  await i.init({
    lng: 'de',
    resources: { de: { common: { b: 'B', a: { x: 'X' } } } },
    ns: ['common'],
  });
  return i;
}

function withBackend(i: i18n, loadPath: unknown) {
  (i.services.backendConnector as unknown as { backend: unknown }).backend = {
    options: { loadPath },
  };
}

const noFetch = vi.fn(async () => {
  throw new Error('fetch should not be called');
}) as unknown as typeof fetch;

test('loadSource string wins and is not approximate', async () => {
  const text = '{\n  "a": "x"\n}\n';
  expect(
    await resolveSource(
      await inst(),
      'de',
      'common',
      opts({ loadSource: async () => text }),
      noFetch,
    ),
  ).toEqual({ text, origin: 'loadSource', approximate: false });
});

test('loadSource receives lng and ns', async () => {
  const loadSource = vi.fn(async () => '{}');
  await resolveSource(await inst(), 'de', 'common', opts({ loadSource }), noFetch);
  expect(loadSource).toHaveBeenCalledWith('de', 'common');
});

test('loadSource object → generated text, approximate', async () => {
  const obj = { z: '1', a: '2' };
  expect(
    await resolveSource(
      await inst(),
      'de',
      'common',
      opts({ loadSource: async () => obj }),
      noFetch,
    ),
  ).toEqual({ text: fromObject(obj, DEFAULT), origin: 'loadSource', approximate: true });
});

test('loadSource object respects format option', async () => {
  const r = await resolveSource(
    await inst(),
    'de',
    'common',
    opts({ loadSource: async () => ({ a: '1' }), format: { indent: 4, finalNewline: false } }),
    noFetch,
  );
  expect(r.text).toBe('{\n    "a": "1"\n}');
});

test('loadSource object with a "default" key from a module namespace is unwrapped', async () => {
  const r = await resolveSource(
    await inst(),
    'de',
    'common',
    opts({ loadSource: async () => ({ default: '{"a":"1"}' }) }),
    noFetch,
  );
  expect(r).toEqual({ text: '{"a":"1"}', origin: 'loadSource', approximate: false });
});

test('loadSource null → missing → "{}" + eol', async () => {
  expect(
    await resolveSource(
      await inst(),
      'de',
      'common',
      opts({ loadSource: async () => null }),
      noFetch,
    ),
  ).toEqual({ text: '{}\n', origin: 'missing', approximate: false });
});

test('loadSource throws → falls through to memory', async () => {
  const r = await resolveSource(
    await inst(),
    'de',
    'common',
    opts({
      loadSource: async () => {
        throw new Error('nope');
      },
    }),
    noFetch,
  );
  expect(r).toEqual({
    text: fromObject({ b: 'B', a: { x: 'X' } }, DEFAULT),
    origin: 'memory',
    approximate: true,
  });
});

test('loadSource undefined → falls through', async () => {
  const r = await resolveSource(
    await inst(),
    'de',
    'common',
    opts({ loadSource: async () => undefined }),
    noFetch,
  );
  expect(r.origin).toBe('memory');
});

test('backend loadPath string is interpolated and fetched', async () => {
  const i = await inst();
  withBackend(i, '/locales/{{lng}}/{{ns}}.json');
  const fetchImpl = vi.fn(async () => new Response('{"a":"b"}'));
  const r = await resolveSource(i, 'de', 'common', opts(), fetchImpl as unknown as typeof fetch);
  expect(fetchImpl).toHaveBeenCalledWith('/locales/de/common.json');
  expect(r).toEqual({ text: '{"a":"b"}', origin: 'backend', approximate: false });
});

test('backend loadPath function supported', async () => {
  const i = await inst();
  withBackend(i, (lngs: string[], nss: string[]) => `/x/${lngs[0]}/${nss[0]}.json`);
  const fetchImpl = vi.fn(async () => new Response('{}'));
  await resolveSource(i, 'de', 'common', opts(), fetchImpl as unknown as typeof fetch);
  expect(fetchImpl).toHaveBeenCalledWith('/x/de/common.json');
});

test('backend 404 → missing', async () => {
  const i = await inst();
  withBackend(i, '/locales/{{lng}}/{{ns}}.json');
  const fetchImpl = vi.fn(async () => new Response('nope', { status: 404 }));
  expect(
    (await resolveSource(i, 'de', 'common', opts(), fetchImpl as unknown as typeof fetch)).origin,
  ).toBe('missing');
});

test('backend network error → memory', async () => {
  const i = await inst();
  withBackend(i, '/locales/{{lng}}/{{ns}}.json');
  const fetchImpl = vi.fn(async () => {
    throw new TypeError('network');
  });
  expect(
    (await resolveSource(i, 'de', 'common', opts(), fetchImpl as unknown as typeof fetch)).origin,
  ).toBe('memory');
});

test('backend without loadPath (e.g. resources-to-backend) → memory', async () => {
  const i = await inst();
  (i.services.backendConnector as unknown as { backend: unknown }).backend = { read() {} };
  expect((await resolveSource(i, 'de', 'common', opts(), noFetch)).origin).toBe('memory');
});

test('no bundle in memory → missing', async () => {
  expect(await resolveSource(await inst(), 'fr', 'common', opts(), noFetch)).toEqual({
    text: '{}\n',
    origin: 'missing',
    approximate: false,
  });
});

test('memory copy is a deep clone', async () => {
  const i = await inst();
  await resolveSource(i, 'de', 'common', opts(), noFetch);
  expect(i.getResourceBundle('de', 'common')).toEqual({ b: 'B', a: { x: 'X' } });
});

test('backend answering 200 with HTML (SPA fallback) is not used as the source', async () => {
  const i = await inst();
  withBackend(i, '/locales/{{lng}}/{{ns}}.json');
  const fetchImpl = vi.fn(
    async () => new Response('<!doctype html><html></html>', { status: 200 }),
  );
  const r = await resolveSource(i, 'de', 'common', opts(), fetchImpl as unknown as typeof fetch);
  expect(r.origin).toBe('memory');
});

test('loadSource returning invalid JSON text falls through', async () => {
  const r = await resolveSource(
    await inst(),
    'de',
    'common',
    opts({ loadSource: async () => 'not json' }),
    noFetch,
  );
  expect(r.origin).toBe('memory');
});

test('sources with a byte-order mark, comments or trailing commas are accepted', async () => {
  for (const text of ['\uFEFF{"a":"1"}', '{\n  // note\n  "a": "1"\n}', '{"a":"1",}']) {
    const r = await resolveSource(
      await inst(),
      'de',
      'common',
      opts({ loadSource: async () => text }),
      noFetch,
    );
    expect(r.origin).toBe('loadSource');
  }
});

describe('a namespace this page has not loaded', () => {
  const withReader = async (read: unknown) => {
    const i = i18next.createInstance();
    await i
      .use({ type: 'backend', read: read as never })
      .init({ lng: 'de', fallbackLng: false, ns: ['common'], defaultNS: 'common' });
    return i;
  };
  const cart = { b: 'B', a: 'A' };
  type Callback = (error: unknown, data: unknown) => void;

  test.each([
    ['callback', (_l: string, _n: string, done: Callback) => done(null, cart)],
    ['promise', async (_l: string, _n: string) => cart],
  ])('is read through the %s backend without loading it into the app', async (_api, read) => {
    const i = await withReader(read);
    const loaded = vi.fn();
    i.on('loaded', loaded);
    expect(await resolveSource(i, 'de', 'cart', opts(), noFetch)).toEqual({
      text: '{\n  "b": "B",\n  "a": "A"\n}\n',
      origin: 'backend',
      approximate: true,
    });
    expect(loaded).not.toHaveBeenCalled();
    expect(i.hasResourceBundle('de', 'cart')).toBe(false);
  });

  test.each([
    ['an error', false],
    ['an error that asks for a retry', true],
  ])('is unavailable after %s, and the app can still load it later', async (_kind, retry) => {
    let online = false;
    const i = await withReader((_l: string, ns: string, done: Callback) =>
      ns === 'cart' && !online ? done(new Error('503'), retry) : done(null, cart),
    );
    const store = createEditStore(
      i,
      'k',
      fakeStorage({
        'k:edits': JSON.stringify([
          { lng: 'de', ns: 'cart', key: 'a', value: 'Neu', original: 'A', updatedAt: 1 },
        ]),
      }),
    );
    expect((await resolveSource(i, 'de', 'cart', opts(), noFetch)).origin).toBe('unavailable');
    online = true;
    await i.loadNamespaces('cart');
    expect(i.t('cart:b')).toBe('B');
    store.dispose();
  });
});
