import type { i18n } from 'i18next';
import type { ResolvedOptions } from '../../types';
import { attempt, getStorage } from '../../core/storage';
import type { EditStore } from '../edits';
import { downloadText, downloadZip } from '../download';
import { buildFile, listChangedFiles, type BuiltFile, type ChangedFile } from '../exporter';
import { bundleId, storeData } from '../i18n-utils';
import { fillTemplate } from '../template';
import { button, el } from './dom';
import { makeDraggable } from './drag';

export const MODE_KEY = 'i18next-edit:mode';

export interface Toolbar {
  readonly editMode: boolean;
  setEditMode(on: boolean): void;
  onEditModeChange(listener: (on: boolean) => void): () => void;
  destroy(): void;
}

/** Languages for the language switch: configured, else `supportedLngs`, else the loaded ones. */
export function languageList(instance: i18n, configured?: string[]): string[] {
  if (configured?.length) return configured;
  const isReal = (lng: string) => lng !== 'cimode';
  const supported = instance.options.supportedLngs;
  if (Array.isArray(supported)) {
    const languages = supported.filter(isReal);
    if (languages.length) return languages;
  }
  return Object.keys(storeData(instance) ?? {}).filter(isReal);
}

function badge(count: number): HTMLElement | null {
  return count > 0 ? el('span', { part: 'badge', className: 'badge', text: String(count) }) : null;
}

function dragHandle(): HTMLButtonElement {
  const handle = button('⋮⋮', 'drag-handle', { className: 'handle' });
  handle.title = 'Drag to move (double-click to reset)';
  handle.setAttribute('aria-label', 'Move toolbar');
  return handle;
}

/** True for targets where the user types, so keyboard shortcuts must not fire there. */
function isTextInput(target: EventTarget): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const plural = (count: number, word: string) => `${count} ${count === 1 ? word : `${word}s`}`;

export function createToolbar(ctx: {
  root: ShadowRoot;
  i18n: i18n;
  store: EditStore;
  options: ResolvedOptions;
  /** Where edit mode is remembered for the tab. Default: sessionStorage. */
  session?: Storage;
  /** Where the toolbar position is remembered. Default: localStorage. */
  storage?: Storage;
}): Toolbar {
  const { root, i18n: instance, store, options } = ctx;
  const session = ctx.session ?? getStorage('session');

  let editMode = attempt(() => session?.getItem(MODE_KEY)) === 'edit';
  let menuOpen = false;
  let exportError = '';
  /** The last export of each file, for the notes below it. */
  const builtFiles = new Map<string, BuiltFile>();
  const listeners = new Set<(on: boolean) => void>();

  const container = el('div', { part: 'toolbar', className: 'toolbar' });
  root.append(container);
  const draggable = makeDraggable({
    panel: container,
    storage: ctx.storage ?? getStorage('local'),
    storageKey: `${options.storageKey}:position`,
  });

  /** Builds a file and remembers what the Export menu should say about it. */
  const buildAndRecord = async (lng: string, ns: string): Promise<BuiltFile> => {
    const file = await buildFile(instance, store, lng, ns, options);
    builtFiles.set(bundleId(lng, ns), file);
    return file;
  };

  const runExport = (task: () => Promise<unknown>) => {
    exportError = '';
    task()
      .then(render)
      .catch((error: unknown) => {
        console.error('[i18next-edit-plugin] export failed', error);
        exportError = `Export failed: ${errorMessage(error)}`;
        render();
      });
  };

  const downloadFile = (file: ChangedFile) =>
    runExport(async () => {
      const built = await buildAndRecord(file.lng, file.ns);
      downloadText(built.fileName, built.content);
    });

  const downloadAll = (files: ChangedFile[]) =>
    runExport(async () => {
      const built = await Promise.all(files.map((file) => buildAndRecord(file.lng, file.ns)));
      downloadZip(
        'translations.zip',
        built.map(({ path, content }) => ({ path, content })),
      );
    });

  const discardAll = () => {
    const total = store.list().length;
    if (globalThis.confirm(`Discard all ${total} edits? This cannot be undone.`)) {
      store.discardAll();
      instance.emit('languageChanged', instance.language);
    }
  };

  const note = (part: string, text: string) => el('span', { part, className: 'note', text });

  const renderFileRow = (file: ChangedFile): HTMLElement => {
    const built = builtFiles.get(bundleId(file.lng, file.ns));
    const label = `${fillTemplate(options.filePath, file.lng, file.ns)} — ${plural(file.changes, 'change')}`;
    return el(
      'div',
      { part: 'file-row', className: 'row' },
      el('span', { text: label }),
      button('Download', 'download', { onClick: () => downloadFile(file) }),
      file.stale > 0 && note('stale', 'Source changed since this edit'),
      built?.editsOnly &&
        note(
          'edits-only',
          'The original file was not found. This file has only your edits: do not replace an existing file with it.',
        ),
      built !== undefined &&
        built.skipped.length > 0 &&
        note('skipped', `Not included (could not be written): ${built.skipped.join(', ')}`),
      built?.approximate &&
        note(
          'approx-notice',
          'Rebuilt from loaded translations – order of number-like keys may differ.',
        ),
    );
  };

  const renderMenuActions = (files: ChangedFile[]): HTMLElement | null => {
    const actions = el(
      'div',
      { className: 'actions' },
      files.length > 1 &&
        button('Download all (.zip)', 'download-all', {
          className: 'primary',
          onClick: () => downloadAll(files),
        }),
      store.list().length > 0 &&
        button('Discard all edits', 'discard', { className: 'danger', onClick: discardAll }),
    );
    return actions.childElementCount ? actions : null;
  };

  const renderMenu = (): HTMLElement => {
    const files = listChangedFiles(store);
    const menu = el(
      'div',
      { part: 'menu', className: 'menu' },
      !store.persistent &&
        el('p', {
          part: 'storage-warning',
          className: 'warning',
          text: "Edits can't be saved in this browser (storage unavailable). They will be lost on reload.",
        }),
      exportError !== '' &&
        el('p', { part: 'export-error', className: 'warning', text: exportError }),
      files.length === 0 && el('p', { className: 'muted', text: 'No changes yet' }),
      ...files.map(renderFileRow),
      renderMenuActions(files),
    );
    menu.setAttribute('role', 'menu');
    menu.hidden = !menuOpen;
    return menu;
  };

  const renderLanguageSelect = (): HTMLSelectElement => {
    const select = el('select', { part: 'lang' });
    select.setAttribute('aria-label', 'Language');
    const languages = languageList(instance, options.languages);
    for (const lng of languages) {
      const option = el('option', { text: lng.toUpperCase() });
      option.value = lng;
      select.append(option);
    }
    // `resolvedLanguage` is a fallback while the chosen language has no translations yet.
    select.value = languages.includes(instance.language)
      ? instance.language
      : (instance.resolvedLanguage ?? instance.language);
    select.addEventListener('change', () => void instance.changeLanguage(select.value));
    return select;
  };

  const renderExportButton = (count: number): HTMLButtonElement => {
    const toggleMenu = () => {
      menuOpen = !menuOpen;
      render();
    };
    const exportButton = button('Export', 'export', { onClick: toggleMenu }, badge(count));
    exportButton.setAttribute('aria-haspopup', 'menu');
    exportButton.setAttribute('aria-expanded', String(menuOpen));
    return exportButton;
  };

  const renderCollapsed = (count: number): HTMLElement[] => {
    const toggle = button(
      '✎ Edit translations',
      'toggle',
      { onClick: () => setEditMode(true) },
      badge(count),
    );
    toggle.title = 'Edit translations (Alt+E)';
    return [dragHandle(), toggle];
  };

  const renderEditing = (count: number): HTMLElement[] => [
    dragHandle(),
    renderLanguageSelect(),
    renderExportButton(count),
    button('Exit', 'exit', { onClick: () => setEditMode(false) }),
    renderMenu(),
  ];

  function render() {
    const count = store.changeCount();
    container.replaceChildren(...(editMode ? renderEditing(count) : renderCollapsed(count)));
    // The width changes between states: keep the toolbar on screen.
    draggable.update();
  }

  function setEditMode(on: boolean) {
    if (on === editMode) return;
    editMode = on;
    if (!on) menuOpen = false;
    // If storage fails, the mode is not remembered across reloads but still works for this page.
    attempt(() => (on ? session?.setItem(MODE_KEY, 'edit') : session?.removeItem(MODE_KEY)));
    render();
    listeners.forEach((listener) => listener(on));
  }

  const onShortcut = (event: KeyboardEvent) => {
    // Option+E types accents/€ on macOS: never steal it from a text field.
    if (event.composedPath().some(isTextInput)) return;
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyE') {
      event.preventDefault();
      setEditMode(!editMode);
    }
  };
  const onLanguageChanged = () => render();

  document.addEventListener('keydown', onShortcut, true);
  instance.on('languageChanged', onLanguageChanged);
  const unsubscribe = store.subscribe(render);
  render();

  return {
    get editMode() {
      return editMode;
    },
    setEditMode,
    onEditModeChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy() {
      document.removeEventListener('keydown', onShortcut, true);
      instance.off('languageChanged', onLanguageChanged);
      unsubscribe();
      listeners.clear();
      draggable.destroy();
      container.remove();
    },
  };
}
