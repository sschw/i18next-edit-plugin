import type { i18n } from 'i18next';
import { attempt, getStorage } from '../../core/storage';
import { buildContextFile, pendingEdits, replaces, type EditContext } from '../context';
import { downloadText, downloadZip } from '../download';
import { compareFiles, listChangedFiles, type BuiltFile, type ChangedFile } from '../exporter';
import { bundleId, storeData } from '../i18n-utils';
import { fillTemplate } from '../template';
import type { ZipFile } from '../zip';
import { button, el } from './dom';
import { makeDraggable } from './drag';

export const MODE_KEY = 'i18next-edit:mode';

export interface Toolbar {
  readonly editMode: boolean;
  setEditMode(on: boolean): void;
  onEditModeChange(listener: (on: boolean) => void): () => void;
  destroy(): void;
}

export interface EditorToolbar extends Toolbar {
  /** Adds a further i18next instance to the language switch and the export. */
  addContext(context: EditContext): void;
}

/** A changed file and the instance it belongs to. */
interface ContextFile extends ChangedFile {
  context: EditContext;
}

const fileId = ({ context, lng, ns }: ContextFile) =>
  JSON.stringify([context.options.storageKey, bundleId(lng, ns)]);

/** Two instances can have a file with the same path: number the later ones. */
function withUniquePaths(files: ZipFile[]): ZipFile[] {
  const used = new Set<string>();
  return files.map(({ path, content }) => {
    let unique = path;
    for (let n = 2; used.has(unique); n++) unique = path.replace(/(\.[^./]*)?$/, ` (${n})$1`);
    used.add(unique);
    return { path: unique, content };
  });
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

export function createToolbar(
  ctx: EditContext & {
    root: ShadowRoot;
    /** Where edit mode is remembered for the tab. Default: sessionStorage. */
    session?: Storage;
    /** Where the toolbar position is remembered. Default: localStorage. */
    storage?: Storage;
  },
): EditorToolbar {
  const { root, options: mainOptions } = ctx;
  const contexts: EditContext[] = [];
  /** The instance whose language the language switch shows. */
  let shownContext: EditContext = ctx;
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
    storageKey: `${mainOptions.storageKey}:position`,
  });

  /** Builds a file and remembers what the Export menu should say about it. */
  const buildAndRecord = async (file: ContextFile): Promise<BuiltFile> => {
    const built = await buildContextFile(contexts, file);
    builtFiles.set(fileId(file), built);
    return built;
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

  const downloadFile = (file: ContextFile) =>
    runExport(async () => {
      const built = await buildAndRecord(file);
      downloadText(built.fileName, built.content);
    });

  const downloadAll = (files: ContextFile[]) =>
    runExport(async () => {
      const results = await Promise.allSettled(files.map(buildAndRecord));
      const built = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
      const errors = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
      if (built.length === 0) throw errors[0];
      downloadZip('translations.zip', withUniquePaths(built));
      if (errors.length > 0) {
        console.error('[i18next-edit-plugin] files missing in the zip', ...errors);
        exportError = `Not in the zip: ${errors.map(errorMessage).join(' ')}`;
      }
    });

  const editCount = () =>
    pendingEdits(contexts).reduce((total, { records }) => total + records.length, 0);

  const changedFiles = (): ContextFile[] =>
    pendingEdits(contexts)
      .flatMap(({ context, records }) =>
        listChangedFiles({ list: () => records }).map((file) => ({ ...file, context })),
      )
      .sort(compareFiles);

  const discardAll = () => {
    if (!globalThis.confirm(`Discard all ${editCount()} edits? This cannot be undone.`)) return;
    for (const { store, showEdits } of [...contexts]) showEdits(store.discardAll());
  };

  const note = (part: string, text: string) => el('span', { part, className: 'note', text });

  const renderFileRow = (file: ContextFile): HTMLElement => {
    const built = builtFiles.get(fileId(file));
    const path = built?.path ?? fillTemplate(file.context.options.filePath, file.lng, file.ns);
    const label = `${path} — ${plural(file.changes, 'change')}`;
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

  const renderMenuActions = (files: ContextFile[]): HTMLElement | null => {
    const actions = el(
      'div',
      { className: 'actions' },
      files.length > 1 &&
        button('Download all (.zip)', 'download-all', {
          className: 'primary',
          onClick: () => downloadAll(files),
        }),
      editCount() > 0 &&
        button('Discard all edits', 'discard', { className: 'danger', onClick: discardAll }),
    );
    return actions.childElementCount ? actions : null;
  };

  const renderMenu = (files: ContextFile[]): HTMLElement => {
    const menu = el(
      'div',
      { part: 'menu', className: 'menu' },
      contexts.some(({ store }) => !store.persistent) &&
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
    const languagesOf = ({ i18n, options }: EditContext) => languageList(i18n, options.languages);
    const languages = [...new Set(contexts.flatMap(languagesOf))];
    for (const lng of languages) {
      const option = el('option', { text: lng.toUpperCase() });
      option.value = lng;
      select.append(option);
    }
    // `resolvedLanguage` is a fallback while the chosen language has no translations yet.
    const { language, resolvedLanguage } = shownContext.i18n;
    select.value = languages.includes(language) ? language : (resolvedLanguage ?? language);
    select.addEventListener('change', () => {
      const offering = contexts.filter((context) => languagesOf(context).includes(select.value));
      // The main instance may not have this language: show one that changes to it.
      shownContext =
        offering.filter((context) => replaces(context, offering[0]!)).at(-1) ?? shownContext;
      for (const { i18n } of offering) void i18n.changeLanguage(select.value);
    });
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

  const renderEditing = (count: number, files: ContextFile[]): HTMLElement[] => [
    dragHandle(),
    renderLanguageSelect(),
    renderExportButton(count),
    button('Exit', 'exit', { onClick: () => setEditMode(false) }),
    renderMenu(files),
  ];

  function render() {
    const files = changedFiles();
    const count = files.reduce((total, file) => total + file.changes, 0);
    container.replaceChildren(...(editMode ? renderEditing(count, files) : renderCollapsed(count)));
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

  const unsubscribers: (() => void)[] = [];
  const addContext = (context: EditContext) => {
    contexts.push(context);
    if (replaces(context, shownContext)) shownContext = context;
    context.i18n.on('languageChanged', onLanguageChanged);
    unsubscribers.push(context.store.subscribe(render), () =>
      context.i18n.off('languageChanged', onLanguageChanged),
    );
    render();
  };

  document.addEventListener('keydown', onShortcut, true);
  addContext({ i18n: ctx.i18n, store: ctx.store, options: ctx.options, showEdits: ctx.showEdits });

  return {
    get editMode() {
      return editMode;
    },
    setEditMode,
    addContext,
    onEditModeChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy() {
      document.removeEventListener('keydown', onShortcut, true);
      unsubscribers.forEach((unsubscribe) => unsubscribe());
      listeners.clear();
      draggable.destroy();
      container.remove();
    },
  };
}
