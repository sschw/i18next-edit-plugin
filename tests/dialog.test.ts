import i18next, { type i18n } from 'i18next';
import { wrap } from '../src/core/markers';
import { createRegistry } from '../src/core/registry';
import { createEditStore, type AppliedEdit, type EditStore } from '../src/editor/edits';
import type { Binding } from '../src/editor/scanner';
import { openEditDialog } from '../src/editor/ui/dialog';
import { createShadowRoot } from '../src/editor/ui/root';
import type { Registry } from '../src/types';
import { fakeStorage } from './helpers/storage';

let i: i18n;
let registry: Registry;
let store: EditStore;
let root: ShadowRoot;
let host: HTMLElement;
let onSaved: ReturnType<typeof vi.fn<(edit: AppliedEdit) => void>>;

beforeEach(async () => {
  i = i18next.createInstance();
  await i.init({
    lng: 'de',
    fallbackLng: 'en',
    ns: ['cart'],
    defaultNS: 'cart',
    resources: {
      de: { cart: { items_one: 'ein Ding', items_other: '{{count}} Dinge', search: 'Suche' } },
      en: { cart: { only: 'Only {{name}}' } },
    },
  });
  registry = createRegistry();
  store = createEditStore(i, 'k', fakeStorage());
  ({ root, host } = createShadowRoot(document));
  onSaved = vi.fn<(edit: AppliedEdit) => void>();
});
afterEach(() => {
  host.remove();
  vi.unstubAllGlobals();
});

const press = (key: string, init: KeyboardEventInit = {}) =>
  value().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));

const entry = (key: string, extra: Partial<Parameters<Registry['register']>[0]> = {}) =>
  registry.register({
    key,
    ns: 'cart',
    lng: 'de',
    usedLng: 'de',
    params: {},
    missing: false,
    ...extra,
  });
const el = document.createElement('div');
const text = (id: number): Binding => ({ id, element: el, kind: 'text' });
const attr = (id: number, attribute: string): Binding => ({
  id,
  element: el,
  kind: 'attribute',
  attribute,
});

function open(bindings: Binding[]) {
  const showEdits = (edits: AppliedEdit[]) => edits.forEach((edit) => onSaved(edit));
  return openEditDialog({
    root,
    registry,
    bindings,
    contextFor: () => ({ i18n: i, store, showEdits }),
  });
}
const q = (part: string) => root.querySelector<HTMLElement>(`[data-part="${part}"]`);
const qa = (part: string) => [...root.querySelectorAll<HTMLElement>(`[data-part="${part}"]`)];
const value = () => q('value') as HTMLTextAreaElement;
const type = (v: string) => {
  value().value = v;
  value().dispatchEvent(new Event('input'));
};

test('shows key, namespace, language and raw template (not rendered text)', () => {
  open([text(entry('items_other', { params: { count: 3 } }))]);
  expect(q('key')!.textContent).toBe('items_other');
  expect(q('ns')!.textContent).toBe('cart');
  expect(q('lng')!.textContent).toBe('de');
  expect(value().value).toBe('{{count}} Dinge');
  expect(q('original')!.textContent).toBe('{{count}} Dinge');
  expect(q('notice')).toBeNull();
  expect(q('pick')).toBeNull();
});

test('fallback notice with exact copy; textarea prefilled with fallback text', () => {
  open([text(entry('only', { usedLng: 'en' }))]);
  expect(q('notice')!.textContent).toBe(
    'Shown from fallback language en. Saving adds this key to de.',
  );
  expect(value().value).toBe('Only {{name}}');
});

test('missing notice', () => {
  open([text(entry('nope', { usedLng: 'en', missing: true }))]);
  expect(q('notice')!.textContent).toBe('Missing in all languages. Saving adds this key to de.');
  expect(value().value).toBe('');
});

test('picker shown for >1 binding with labels Text / placeholder; selecting switches entry', () => {
  open([text(entry('items_one')), attr(entry('search'), 'placeholder')]);
  expect(qa('pick').map((b) => b.textContent)).toEqual(['Text', 'placeholder']);
  expect(q('key')!.textContent).toBe('items_one');
  qa('pick')[1]!.click();
  expect(q('key')!.textContent).toBe('search');
  expect(value().value).toBe('Suche');
  expect(qa('pick')[1]!.getAttribute('aria-pressed')).toBe('true');
});

test('several text bindings are labelled with their key', () => {
  open([text(entry('items_one')), text(entry('search'))]);
  expect(qa('pick').map((b) => b.textContent)).toEqual(['Text: items_one', 'Text: search']);
});

test('attributes with the same name are labelled with their key', () => {
  open([text(entry('items_one')), attr(entry('search'), 'title'), attr(entry('only'), 'title')]);
  expect(qa('pick').map((b) => b.textContent)).toEqual(['Text', 'title: search', 'title: only']);
});

test('placeholder warning is non-blocking', () => {
  open([text(entry('items_other', { params: { count: 3 } }))]);
  expect(q('warning')!.hidden).toBe(true);
  type('Dinge');
  expect(q('warning')!.hidden).toBe(false);
  expect(q('warning')!.textContent).toContain('{{count}}');
  expect((q('save') as HTMLButtonElement).disabled).toBe(false);
});

test('Save stores the edit, calls onSaved and closes', () => {
  open([text(entry('items_other'))]);
  type('{{count}} Sachen');
  q('save')!.click();
  expect(store.get('de', 'cart', 'items_other')).toMatchObject({
    value: '{{count}} Sachen',
    original: '{{count}} Dinge',
  });
  expect(onSaved.mock.calls).toEqual([
    [{ lng: 'de', ns: 'cart', key: 'items_other', value: '{{count}} Sachen' }],
  ]);
  expect(q('dialog')).toBeNull();
});

test('Save passes fallbackLng when shown from fallback', () => {
  open([text(entry('only', { usedLng: 'en' }))]);
  type('Nur {{name}}');
  q('save')!.click();
  expect(store.get('de', 'cart', 'only')).toMatchObject({
    value: 'Nur {{name}}',
    fallbackLng: 'en',
    original: undefined,
  });
});

test('Ctrl/Cmd+Enter saves', () => {
  open([text(entry('search'))]);
  type('Finden');
  value().dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }),
  );
  expect(store.get('de', 'cart', 'search')?.value).toBe('Finden');
  open([text(entry('search'))]);
  type('Finden2');
  value().dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }),
  );
  expect(store.get('de', 'cart', 'search')?.value).toBe('Finden2');
});

test('Revert calls store.revert and reports the restored value', () => {
  store.save({ lng: 'de', ns: 'cart', key: 'search', value: 'Finden' });
  open([text(entry('search'))]);
  expect(value().value).toBe('Finden');
  expect(q('original')!.textContent).toBe('Suche');
  q('revert')!.click();
  expect(store.get('de', 'cart', 'search')).toBeUndefined();
  expect(i.getResource('de', 'cart', 'search')).toBe('Suche');
  expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ key: 'search', value: 'Suche' }));
});

test('Revert disabled when there is no edit', () => {
  open([text(entry('search'))]);
  expect((q('revert') as HTMLButtonElement).disabled).toBe(true);
});

test('keys rendered via textContent (no HTML injection)', () => {
  open([text(entry('<img src=x onerror=alert(1)>'))]);
  expect(q('key')!.textContent).toBe('<img src=x onerror=alert(1)>');
  expect(root.querySelector('img')).toBeNull();
});

test('expired registry entry shows a message instead of fields', () => {
  open([text(424242)]);
  expect(q('dialog')!.textContent).toContain('Reload the page');
  expect(q('value')).toBeNull();
});

describe('unsaved text', () => {
  const twoEntries = () => [text(entry('items_one')), attr(entry('search'), 'title')];

  test('is kept when switching between translations', () => {
    open(twoEntries());
    type('ein Entwurf');
    qa('pick')[1]!.click();
    qa('pick')[0]!.click();
    expect(value().value).toBe('ein Entwurf');
  });

  test('is marked in the picker', () => {
    open(twoEntries());
    type('ein Entwurf');
    qa('pick')[1]!.click();
    expect(qa('pick').map((b) => b.textContent)).toEqual(['Text (edited)', 'title']);
  });

  test('of every translation is saved by Save', () => {
    open(twoEntries());
    type('eins');
    qa('pick')[1]!.click();
    type('zwei');
    q('save')!.click();
    expect(store.get('de', 'cart', 'items_one')?.value).toBe('eins');
    expect(store.get('de', 'cart', 'search')?.value).toBe('zwei');
    expect(onSaved).toHaveBeenCalledTimes(2);
  });

  test('Save leaves a translation alone that was only looked at', () => {
    open([text(entry('search')), attr(entry('only', { usedLng: 'en' }), 'title')]);
    type('Finden');
    qa('pick')[1]!.click();
    q('save')!.click();
    expect(store.list().map((r) => r.key)).toEqual(['search']);
  });

  describe.each(['Escape', 'Cancel'])('%s', (how) => {
    const cancel = () => (how === 'Escape' ? press('Escape') : q('cancel')!.click());
    const openAndCancel = () => {
      // Frames can block `confirm()`, which then answers "no" without asking.
      vi.stubGlobal('confirm', () => false);
      open([text(entry('search'))]);
      type('Finden');
      cancel();
    };

    test('asks first, and can go back to editing', () => {
      openAndCancel();
      expect(q('discard-question')!.textContent).toContain('Discard your unsaved changes?');
      expect(q('save')!.closest<HTMLElement>('.buttons')!.hidden).toBe(true);
      q('keep-editing')!.click();
      expect(q('discard-question')).toBeNull();
      expect(q('save')!.closest<HTMLElement>('.buttons')!.hidden).toBe(false);
      expect(value().value).toBe('Finden');
    });

    test('closes the dialog without saving once confirmed', () => {
      openAndCancel();
      q('discard-changes')!.click();
      expect(q('dialog')).toBeNull();
      expect(store.list()).toEqual([]);
    });

    test('does not ask without changes', () => {
      open([text(entry('search'))]);
      cancel();
      expect(q('dialog')).toBeNull();
    });
  });

  test('a second Escape goes back to editing', () => {
    open([text(entry('search'))]);
    type('Finden');
    press('Escape');
    press('Escape');
    expect(q('discard-question')).toBeNull();
    expect(value().value).toBe('Finden');
  });

  test('Cancel also asks when the selected translation has expired', () => {
    open([text(entry('search')), attr(424242, 'title')]);
    type('Finden');
    qa('pick')[1]!.click();
    q('cancel')!.click();
    expect(q('discard-question')).not.toBeNull();
    q('keep-editing')!.click();
    expect(root.activeElement).toBe(q('cancel'));
    qa('pick')[0]!.click();
    expect(value().value).toBe('Finden');
  });

  test('Escape that cancels an IME composition is ignored', () => {
    open([text(entry('search'))]);
    type('Finden');
    press('Escape', { isComposing: true });
    expect(q('discard-question')).toBeNull();
    expect(q('dialog')).not.toBeNull();
  });

  test('of another translation survives a revert', () => {
    store.save({ lng: 'de', ns: 'cart', key: 'search', value: 'Finden' });
    open(twoEntries());
    type('ein Entwurf');
    qa('pick')[1]!.click();
    q('revert')!.click();
    expect(store.get('de', 'cart', 'search')).toBeUndefined();
    expect(value().value).toBe('Suche');
    qa('pick')[0]!.click();
    expect(value().value).toBe('ein Entwurf');
  });
});

describe('an edit whose source changed', () => {
  beforeEach(() => {
    const record = { lng: 'de', ns: 'cart', key: 'search', value: 'Mine', original: 'OLD' };
    const storage = fakeStorage({ 'k:edits': JSON.stringify([{ ...record, updatedAt: 1 }]) });
    store = createEditStore(i, 'k', storage);
    open([text(entry('search'))]);
  });

  test('says so and shows the current source text', () => {
    expect(q('stale')!.textContent).toBe(
      'The original text has changed since this edit. Save to keep your translation, or revert to use the new original.',
    );
    expect(q('original')!.textContent).toBe('Suche');
    expect(value().value).toBe('Mine');
  });

  test('Revert reports the current source text', () => {
    q('revert')!.click();
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ value: 'Suche' }));
  });
});

test('a missing key starts with its default text', () => {
  open([text(entry('nope', { usedLng: 'en', missing: true, defaultValue: 'Hi {{name}}' }))]);
  expect(value().value).toBe('Hi {{name}}');
  expect(q('original')!.textContent).toBe('Hi {{name}}');
  expect(q('original')!.previousElementSibling!.textContent).toBe('Original (default text)');
  type('Hallo');
  expect(q('warning')!.textContent).toContain('{{name}}');
});

test('a default text from another t() is shown and saved without its markers', () => {
  const defaultValue = `${wrap(7, 'Senden')}!`;
  open([text(entry('nope', { usedLng: 'en', missing: true, defaultValue }))]);
  expect(q('original')!.textContent).toBe('Senden!');
  q('save')!.click();
  expect(store.get('de', 'cart', 'nope')!.value).toBe('Senden!');
});

test('reverting a new key reports that it has no value any more', () => {
  store.save({ lng: 'de', ns: 'cart', key: 'neu', value: 'Neu' });
  open([text(entry('neu'))]);
  q('revert')!.click();
  expect(onSaved.mock.calls[0]![0]).toMatchObject({ key: 'neu', value: undefined });
});

test('a string of an instance the editor does not know is not editable', () => {
  openEditDialog({
    root,
    registry,
    bindings: [text(entry('search'))],
    contextFor: () => undefined,
  });
  expect(q('value')).toBeNull();
  expect(q('dialog')!.textContent).toContain('Reload the page');
});

test('the same key of two instances has separate drafts', () => {
  const other = i18next.createInstance();
  void other.init({ lng: 'de', resources: { de: { cart: { search: 'Finden' } } } });
  const otherStore = createEditStore(other, 'k2', fakeStorage());
  const ids = [i, other].map((i18n) => entry('search', { i18n }));
  openEditDialog({
    root,
    registry,
    bindings: [text(ids[0]!), attr(ids[1]!, 'title')],
    contextFor: (e) => ({
      i18n: e.i18n!,
      store: e.i18n === other ? otherStore : store,
      showEdits: () => {},
    }),
  });
  expect(value().value).toBe('Suche');
  root.querySelectorAll<HTMLElement>('[data-part="pick"]')[1]!.click();
  expect(value().value).toBe('Finden');
  type('Los');
  q('save')!.click();
  expect(otherStore.list()).toMatchObject([{ key: 'search', value: 'Los' }]);
  expect(store.list()).toEqual([]);
});
