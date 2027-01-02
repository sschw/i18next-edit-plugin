import i18next, { type i18n } from 'i18next';
import { EditPlugin } from '../src/core/plugin';
import { createRegistry } from '../src/core/registry';
import { createScanner } from '../src/editor/scanner';
import { rerender } from '../src/editor/rerender';

const flush = () => new Promise((r) => setTimeout(r, 0));

let i: i18n;
const registry = createRegistry();

beforeEach(async () => {
  i = i18next.createInstance();
  await i
    .use(
      EditPlugin(
        { enabled: true },
        { registry, loadEditor: async () => ({ startEditor: () => {} }) },
      ),
    )
    .init({ lng: 'de', resources: { de: { translation: { hi: 'Hallo {{name}}', other: 'X' } } } });
});

test('rerender patches single-text-node bindings, emits languageChanged and onEdit', async () => {
  document.body.innerHTML = `<p id="p">${i.t('hi', { name: 'Ana' })}</p><p id="q">Hey ${i.t('hi', { name: 'Bo' })}</p><p id="r">${i.t('other')}</p>`;
  const scanner = createScanner(document, [], () => false);
  const changed = vi.fn();
  const onEdit = vi.fn();
  i.on('languageChanged', changed);
  i.addResource('de', 'translation', 'hi', 'Servus {{name}}');
  const edit = { lng: 'de', ns: 'translation', key: 'hi', value: 'Servus {{name}}' };
  rerender({ i18n: i, scanner, registry, onEdit }, [edit]);
  await flush();
  expect(document.querySelector('#p')!.textContent).toBe('Servus Ana');
  expect(document.querySelector('#q')!.textContent).toBe('Hey Hallo Bo');
  expect(document.querySelector('#r')!.textContent).toBe('X');
  expect(changed).toHaveBeenCalledWith('de');
  expect(onEdit).toHaveBeenCalledWith(edit);
  // The patched node is still editable: it is re-bound by the scanner.
  expect(scanner.bindingsFor(document.querySelector('#p')!)).toHaveLength(1);
  scanner.disconnect();
});

test('several edits cause a single re-render', () => {
  const scanner = createScanner(document, [], () => false);
  const changed = vi.fn();
  const onEdit = vi.fn();
  i.on('languageChanged', changed);
  const edit = (key: string) => ({ lng: 'de', ns: 'translation', key, value: 'x' });
  rerender({ i18n: i, scanner, registry, onEdit }, [edit('hi'), edit('other')]);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(onEdit).toHaveBeenCalledTimes(2);
  scanner.disconnect();
});

test('a key without an edit shows its default text again', async () => {
  document.body.innerHTML = `<p id="p">${i.t('checkout', 'Zur Kasse')}</p>`;
  const scanner = createScanner(document, [], () => false);
  const show = async (value: string | undefined) => {
    rerender({ i18n: i, scanner, registry }, [
      { lng: 'de', ns: 'translation', key: 'checkout', value },
    ]);
    await flush();
    return document.querySelector('#p')!.textContent;
  };
  i.addResource('de', 'translation', 'checkout', 'Kasse');
  expect(await show('Kasse')).toBe('Kasse');
  i.removeResourceBundle('de', 'translation');
  expect(await show(undefined)).toBe('Zur Kasse');
  scanner.disconnect();
});

test('errors in the code of the app are logged and do not stop the update', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const scanner = createScanner(document, [], () => false);
  const onEdit = vi.fn(() => {
    throw new Error('onEdit');
  });
  i.on('languageChanged', () => {
    throw new Error('listener');
  });
  const edit = (key: string) => ({ lng: 'de', ns: 'translation', key, value: 'x' });
  rerender({ i18n: i, scanner, registry, onEdit }, [edit('hi'), edit('other')]);
  expect(onEdit).toHaveBeenCalledTimes(2);
  expect(error).toHaveBeenCalledTimes(3);
  error.mockRestore();
  scanner.disconnect();
});
