import i18next, { type i18n } from 'i18next';
import { wrap } from '../src/core/markers';
import { createRegistry } from '../src/core/registry';
import { startEditor } from '../src/editor/index';
import { opts } from './helpers/options';

let i: i18n;
beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  document.body.innerHTML = '';
  i = i18next.createInstance();
  await i.init({ lng: 'de', resources: { de: { translation: { a: 'A' } } } });
});

test('creates exactly one root host; second call is a no-op', () => {
  const registry = createRegistry();
  startEditor(i, registry, opts());
  startEditor(i, registry, opts());
  expect(document.querySelectorAll('[data-i18next-edit-root]')).toHaveLength(1);
  const host = document.querySelector('[data-i18next-edit-root]')!;
  expect(host.shadowRoot!.querySelector('[data-part="toggle"]')).not.toBeNull();
});

test('strips markers present in the page at start', () => {
  document.body.innerHTML = `<p id="p">${wrap(0, 'A')}</p>`;
  startEditor(i, createRegistry(), opts());
  expect(document.querySelector('#p')!.innerHTML).toBe('A');
});

test('markers inside the editor root are not bound', async () => {
  const registry = createRegistry();
  startEditor(i, registry, opts());
  const host = document.querySelector('[data-i18next-edit-root]')!;
  const inside = document.createElement('span');
  inside.textContent = wrap(1, 'x');
  host.append(inside);
  await new Promise((r) => setTimeout(r, 0));
  expect(inside.textContent).toContain('x');
  expect(/[\u200B-\u200D\u2060\uFEFF]/.test(inside.textContent!)).toBe(true);
});

test('re-applies persisted edits and asks the app to re-render', () => {
  localStorage.setItem(
    'i18next-edit:edits',
    JSON.stringify([
      { lng: 'de', ns: 'translation', key: 'a', value: 'AA', original: 'A', updatedAt: 1 },
    ]),
  );
  const changed = vi.fn();
  i.on('languageChanged', changed);
  startEditor(i, createRegistry(), opts());
  expect(i.t('a')).toBe('AA');
  expect(changed).toHaveBeenCalledWith('de');
});

test('an edit from another tab updates the page', async () => {
  const registry = createRegistry();
  startEditor(i, registry, opts());
  const changed = vi.fn();
  i.on('languageChanged', changed);
  localStorage.setItem(
    'i18next-edit:edits',
    JSON.stringify([
      { lng: 'de', ns: 'translation', key: 'a', value: 'Tab 2', original: 'A', updatedAt: 1 },
    ]),
  );
  window.dispatchEvent(new StorageEvent('storage', { key: 'i18next-edit:edits' }));
  expect(changed).toHaveBeenCalledWith('de');
  expect(i.t('a')).toBe('Tab 2');
});
