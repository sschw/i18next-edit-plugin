import type { i18n } from 'i18next';
import { getStorage } from '../core/storage';
import type { ResolvedOptions, StartEditor } from '../types';
import type { EditContext } from './context';
import { createEditStore, createLocalChanges, type AppliedEdit, type LocalChanges } from './edits';
import { resolveOptions } from './options';
import { rerender, runAppCode } from './rerender';
import { createScanner } from './scanner';
import { openEditDialog } from './ui/dialog';
import { createInteraction } from './ui/interaction';
import { createShadowRoot } from './ui/root';
import { createToolbar } from './ui/toolbar';

const insideEditor = (n: Node): boolean => {
  const el = n instanceof Element ? n : n.parentElement;
  return Boolean(el?.closest('[data-i18next-edit-root]'));
};

/**
 * Entry point of the lazily loaded editor chunk. The first i18next instance on the page starts
 * the editor; further ones join it.
 */
export const startEditor: StartEditor = (instance, registry, pluginOptions) => {
  if (registry.addInstance) return registry.addInstance(instance, pluginOptions);
  const options = resolveOptions(pluginOptions);

  const { root, attach } = createShadowRoot(document);
  const scanner = createScanner(document, options.attributes, insideEditor);
  const contexts: EditContext[] = [];
  /** By storage key. */
  const localChanges = new Map<string, LocalChanges>();

  const createContext = (i18n: i18n, options: ResolvedOptions): EditContext => {
    const changes = localChanges.get(options.storageKey) ?? createLocalChanges();
    localChanges.set(options.storageKey, changes);
    const store = createEditStore(i18n, options.storageKey, getStorage('local'), changes);
    const showEdits = (edits: AppliedEdit[]) =>
      rerender({ i18n, scanner, registry, onEdit: options.onEdit }, edits);
    store.onRemoteEdits(showEdits);
    const context = { i18n, store, options, showEdits };
    // Browsers report storage changes to other tabs only, so tell the page's other instances.
    const syncSiblings = () =>
      contexts
        .filter((other) => other !== context && other.options.storageKey === options.storageKey)
        .forEach((other) => other.store.sync());
    store.subscribe(syncSiblings);
    contexts.push(context);
    // Starting may have removed edits that the source already contains.
    syncSiblings();
    return context;
  };
  /** Persisted edits were applied by the store; let the app re-render with them. */
  const showPersistedEdits = ({ i18n, store }: EditContext) => {
    if (store.list().length > 0) runAppCode(() => i18n.emit('languageChanged', i18n.language));
  };

  const mainContext = createContext(instance, options);
  const toolbar = createToolbar({ root, ...mainContext });
  createInteraction({
    doc: document,
    root,
    scanner,
    toolbar,
    openDialog: (bindings) =>
      openEditDialog({
        root,
        registry,
        bindings,
        contextFor: (entry) =>
          entry.i18n ? contexts.find(({ i18n }) => i18n === entry.i18n) : mainContext,
      }),
  });
  registry.addInstance = (i18n, pluginOptions) => {
    if (contexts.some((context) => context.i18n === i18n)) return;
    attach();
    const options = resolveOptions(pluginOptions);
    scanner.addAttributes(options.attributes);
    const context = createContext(i18n, options);
    toolbar.addContext(context);
    showPersistedEdits(context);
  };
  showPersistedEdits(mainContext);
};
