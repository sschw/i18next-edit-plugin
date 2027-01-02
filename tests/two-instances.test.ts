// In its own file: editors can't be stopped, and one from another test would read the markers first.
import i18next, { type Resource } from 'i18next';
import { EditPlugin } from '../src/core/plugin';
import { createRegistry } from '../src/core/registry';
import { startEditor } from '../src/editor/index';
import { flakyStorage } from './helpers/storage';

describe('two i18next instances on one page', () => {
  const registry = createRegistry();
  const appWith = async (ns: string, resources: Resource) => {
    const x = i18next.createInstance();
    await x
      .use(EditPlugin({ enabled: true }, { registry, loadEditor: async () => ({ startEditor }) }))
      .init({ lng: 'de', ns: [ns], defaultNS: ns, resources });
    return x;
  };
  const app = (ns: string, text: string) => appWith(ns, { de: { [ns]: { title: text } } });

  test('share one toolbar, and each text opens and saves in its own instance', async () => {
    const one = await app('one', 'Eins');
    const two = await app('two', 'Zwei');
    await vi.waitFor(() => expect(registry.addInstance).toBeDefined());
    const render = () => {
      document.querySelector('main')?.remove();
      const main = document.createElement('main');
      main.innerHTML = `<p id="one">${one.t('title')}</p><p id="two">${two.t('title')}</p>`;
      document.body.append(main);
    };
    render();
    await new Promise((r) => setTimeout(r, 0));

    const hosts = document.querySelectorAll('[data-i18next-edit-root]');
    expect(hosts).toHaveLength(1);
    const ui = <T extends HTMLElement>(part: string) =>
      hosts[0]!.shadowRoot!.querySelector<T>(`[data-part="${part}"]`)!;
    ui('toggle').click();
    for (const [id, ns] of [
      ['one', 'one'],
      ['two', 'two'],
    ]) {
      const dblclick = new MouseEvent('dblclick', { bubbles: true, composed: true });
      document.querySelector(`#${id}`)!.dispatchEvent(dblclick);
      expect(ui('ns').textContent).toBe(ns);
      ui<HTMLTextAreaElement>('value').value = `${ns} neu`;
      ui('save').click();
    }
    expect(one.getResource('de', 'one', 'title')).toBe('one neu');
    expect(two.getResource('de', 'two', 'title')).toBe('two neu');
    expect(one.hasResourceBundle('de', 'two')).toBe(false);
  });

  test('an instance that starts after the page cleared its body brings the toolbar back', async () => {
    await app('one', 'Eins');
    await vi.waitFor(() => expect(registry.addInstance).toBeDefined());
    document.body.innerHTML = '';
    await app('three', 'Drei');
    await vi.waitFor(() =>
      expect(document.querySelectorAll('[data-i18next-edit-root]')).toHaveLength(1),
    );
  });

  test.each([
    ['own', () => ({ de: { own: { a: { b: 'B' }, c: 'C' } } })],
    // Both instances then work on the same objects.
    [
      'same',
      (
        (shared) => () =>
          shared
      )({ de: { same: { a: { b: 'B' }, c: 'C' } } }),
    ],
  ])('keep the edits of a shared namespace in step (%s resources)', async (ns, resources) => {
    const [one, two] = [await appWith(ns, resources()), await appWith(ns, resources())];
    await vi.waitFor(() => expect(registry.addInstance).toBeDefined());
    await new Promise((r) => setTimeout(r, 20));
    const main = document.createElement('main');
    main.innerHTML = `<p id="p1">${one.t('a.b')}</p><p id="p2">${two.t('a.b')}</p><p id="p3">${two.t('c')}</p>`;
    document.body.append(main);
    await new Promise((r) => setTimeout(r, 0));
    const shadow = document.querySelector('[data-i18next-edit-root]')!.shadowRoot!;
    const ui = <T extends HTMLElement>(part: string) =>
      shadow.querySelector<T>(`[data-part="${part}"]`)!;
    ui('toggle')?.click();
    const openDialog = (id: string) =>
      main
        .querySelector(id)!
        .dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    const edit = (id: string, value: string) => {
      openDialog(id);
      ui<HTMLTextAreaElement>('value').value = value;
      ui('save').click();
    };
    const rows = () =>
      [...shadow.querySelectorAll('[data-part="file-row"]')]
        .map((row) => row.textContent)
        .filter((text) => text.includes(`/${ns}.json`));

    edit('#p1', 'neu');
    await new Promise((r) => setTimeout(r, 0));
    expect(two.getResource('de', ns, 'a.b')).toBe('neu');
    expect(main.querySelector('#p2')!.textContent).toBe('neu');
    edit('#p3', 'C neu');
    expect(rows()).toEqual([`de/${ns}.json — 2 changesDownload`]);

    openDialog('#p1');
    ui('revert').click();
    await new Promise((r) => setTimeout(r, 0));
    expect(rows()).toEqual([`de/${ns}.json — 1 changeDownload`]);
    expect([one, two].map((x) => x.getResource('de', ns, 'a.b'))).toEqual(['B', 'B']);
    expect(main.querySelector('#p2')!.textContent).toBe('B');
    main.remove();
  });

  test('share their edits when the browser cannot store them', async () => {
    const storage = flakyStorage();
    storage.failWrites = true;
    vi.stubGlobal('localStorage', storage);
    const resources = () => ({ de: { full: { a: 'A', b: 'B' } } });
    const [one, two] = [await appWith('full', resources()), await appWith('full', resources())];
    await new Promise((r) => setTimeout(r, 20));
    const main = document.createElement('main');
    main.innerHTML = `<p id="f1">${one.t('a')}</p><p id="f2">${two.t('b')}</p>`;
    document.body.append(main);
    await new Promise((r) => setTimeout(r, 0));
    const shadow = document.querySelector('[data-i18next-edit-root]')!.shadowRoot!;
    const ui = <T extends HTMLElement>(part: string) =>
      shadow.querySelector<T>(`[data-part="${part}"]`)!;
    ui('toggle')?.click();
    for (const id of ['#f1', '#f2']) {
      main
        .querySelector(id)!
        .dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
      ui<HTMLTextAreaElement>('value').value = 'neu';
      ui('save').click();
    }
    const rows = [...shadow.querySelectorAll('[data-part="file-row"]')].map((r) => r.textContent);
    expect(rows.filter((row) => row.includes('/full.json'))).toEqual([
      'de/full.json — 2 changesDownload',
    ]);
    expect(two.getResource('de', 'full', 'a')).toBe('neu');
    vi.unstubAllGlobals();
    main.remove();
  });
});
