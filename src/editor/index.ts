import type { i18n } from 'i18next';
import type { StartEditor } from '../types';
import { createEditStore } from './edits';
import { rerender } from './rerender';
import { createScanner } from './scanner';
import { openEditDialog } from './ui/dialog';
import { createInteraction } from './ui/interaction';
import { createShadowRoot } from './ui/root';
import { createToolbar } from './ui/toolbar';

const started = new WeakSet<i18n>();

const insideEditor = (n: Node): boolean => {
  const el = n instanceof Element ? n : n.parentElement;
  return Boolean(el?.closest('[data-i18next-edit-root]'));
};

/** Entry point of the lazily loaded editor chunk. */
export const startEditor: StartEditor = (instance, registry, options) => {
  if (started.has(instance)) return;
  started.add(instance);

  const { root } = createShadowRoot(document);
  const store = createEditStore(instance, options.storageKey);
  const scanner = createScanner(document, options.attributes, insideEditor);
  const toolbar = createToolbar({ root, i18n: instance, store, options });
  createInteraction({
    doc: document,
    root,
    scanner,
    toolbar,
    openDialog: (bindings) =>
      openEditDialog({
        root,
        i18n: instance,
        registry,
        store,
        bindings,
        onSaved: (edit) =>
          rerender({ i18n: instance, scanner, registry, onEdit: options.onEdit }, edit),
      }),
  });

  // Persisted edits were applied to the store above; let the app re-render with them.
  if (store.list().length > 0) instance.emit('languageChanged', instance.language);
};
