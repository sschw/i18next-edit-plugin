// In its own file: editors can't be stopped, and one from another test would read the markers first.
import i18next from 'i18next';
import { EditPlugin } from '../src/core/plugin';
import { createRegistry } from '../src/core/registry';
import { startEditor } from '../src/editor/index';
import type { Registry } from '../src/types';

describe('two i18next instances on one page', () => {
  const app = async (ns: string, text: string) => {
    const x = i18next.createInstance();
    await x
      .use(EditPlugin({ enabled: true }, { registry, loadEditor: async () => ({ startEditor }) }))
      .init({ lng: 'de', ns: [ns], defaultNS: ns, resources: { de: { [ns]: { title: text } } } });
    return x;
  };
  let registry: Registry;
  beforeEach(() => {
    registry = createRegistry();
  });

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
});
