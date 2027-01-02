import type { i18n } from 'i18next';
import type { Registry, RegistryEntry } from '../../types';
import type { EditContext } from '../context';
import type { AppliedEdit, EditRecord, EditStore } from '../edits';
import { stringResource } from '../i18n-utils';
import type { Binding } from '../scanner';
import { diffTemplateTokens } from '../template';
import { strip } from '../tokens';
import { button, el } from './dom';

/** Everything the dialog shows about one translation. */
interface EntryTexts {
  /** The value is shown from `usedLng` because it's missing in `lng`. */
  isFallback: boolean;
  record: EditRecord | undefined;
  /** Current value in i18next for `lng`. */
  current: string | undefined;
  /** Text shown instead while the key is missing in `lng`, and where it comes from. */
  fallbackText: string | undefined;
  fallbackName: string | undefined;
  /** Source text the edit replaces. */
  original: string | undefined;
}

/** The text an edit replaces: the source's current text if it changed since the edit. */
const sourceText = (record: EditRecord) => (record.stale ? record.source : record.original);

/** The instance a translation belongs to. */
type DialogContext = Pick<EditContext, 'i18n' | 'store' | 'showEdits'>;

/** Text typed for one translation, kept while the dialog is open. */
interface Draft {
  context: DialogContext;
  entry: RegistryEntry;
  isFallback: boolean;
  initial: string;
  value: string;
}

function entryTexts(instance: i18n, store: EditStore, entry: RegistryEntry): EntryTexts {
  const { lng, ns, key, usedLng } = entry;
  const record = store.get(lng, ns, key);
  const current = stringResource(instance, lng, ns, key);
  const fallbackResource = usedLng ? stringResource(instance, usedLng, ns, key) : undefined;
  return {
    isFallback: !entry.missing && usedLng !== undefined && usedLng !== lng,
    record,
    current,
    // The default text can come from another `t()` call and carry its markers.
    fallbackText: fallbackResource ?? (entry.defaultValue && strip(entry.defaultValue)),
    fallbackName: fallbackResource === undefined ? 'default text' : usedLng,
    original: record ? sourceText(record) : current,
  };
}

function renderDetails({ key, ns, lng }: RegistryEntry): HTMLElement {
  return el(
    'dl',
    {},
    el('dt', { text: 'Key' }),
    el('dd', { part: 'key', text: key }),
    el('dt', { text: 'Namespace' }),
    el('dd', { part: 'ns', text: ns }),
    el('dt', { text: 'Language' }),
    el('dd', { part: 'lng', text: lng }),
  );
}

function noticeFor(entry: RegistryEntry, isFallback: boolean): HTMLElement | null {
  const text = entry.missing
    ? `Missing in all languages. Saving adds this key to ${entry.lng}.`
    : isFallback
      ? `Shown from fallback language ${entry.usedLng}. Saving adds this key to ${entry.lng}.`
      : undefined;
  return text ? el('p', { part: 'notice', className: 'notice', text }) : null;
}

/** Describes placeholders that differ between `reference` and `edited`, or '' when none do. */
function placeholderWarning(instance: i18n, reference: string, edited: string): string {
  const { prefix, suffix } = instance.options.interpolation ?? {};
  const { missing, added } = diffTemplateTokens(reference, edited, { prefix, suffix });
  const changes = [];
  if (missing.length) changes.push(`missing ${missing.join(' ')}`);
  if (added.length) changes.push(`added ${added.join(' ')}`);
  return changes.length ? `Placeholders changed: ${changes.join('; ')}` : '';
}

/** Opens `dialog` as a modal, falling back to a plain open dialog where that fails. */
function showDialog(dialog: HTMLDialogElement): void {
  try {
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
      return;
    }
  } catch {
    // e.g. not connected or already open in an unusual way: show it non-modally.
  }
  dialog.setAttribute('open', '');
}

export function openEditDialog(ctx: {
  root: ShadowRoot;
  registry: Registry;
  bindings: Binding[];
  /** `undefined` when the editor doesn't know the instance (yet). */
  contextFor(entry: RegistryEntry): DialogContext | undefined;
}): HTMLDialogElement {
  const { root, registry, bindings } = ctx;
  root.querySelector('dialog[data-part="dialog"]')?.remove();

  const dialog = el('dialog', { part: 'dialog' });
  dialog.setAttribute('aria-label', 'Edit translation');
  let selectedIndex = 0;
  const drafts = new Map<string, Draft>();

  const draftId = ({ i18n, lng, ns, key }: RegistryEntry) =>
    JSON.stringify([i18n && registry.instanceNumber(i18n), lng, ns, key]);
  const unsavedDrafts = () => [...drafts.values()].filter((draft) => draft.value !== draft.initial);

  const close = () => {
    if (dialog.open) dialog.close();
    dialog.remove();
  };
  const cancel = () => {
    if (unsavedDrafts().length === 0) return close();
    if (dialog.querySelector('[data-part="discard-question"]')) return keepEditing();
    askToDiscard();
  };
  const buttonRow = () => dialog.querySelector<HTMLElement>('.buttons')!;
  const keepEditing = () => {
    dialog.querySelector('[data-part="discard-question"]')?.remove();
    buttonRow().hidden = false;
    (dialog.querySelector('textarea') ?? buttonRow().querySelector('button'))?.focus();
  };
  /** Asks in place of the dialog's buttons: frames can block `confirm()`, which then says no. */
  const askToDiscard = () => {
    const keepButton = button('Keep editing', 'keep-editing', { onClick: keepEditing });
    const question = el(
      'div',
      { part: 'discard-question', className: 'question' },
      el('span', { className: 'spacer', text: 'Discard your unsaved changes?' }),
      keepButton,
      button('Discard', 'discard-changes', { className: 'danger', onClick: close }),
    );
    question.setAttribute('role', 'group');
    question.setAttribute('aria-label', 'Discard your unsaved changes?');
    buttonRow().hidden = true;
    dialog.append(question);
    keepButton.focus();
  };

  const pickerLabel = (binding: Binding) => {
    const entry = registry.get(binding.id);
    const draft = entry && drafts.get(draftId(entry));
    const suffix = draft && draft.value !== draft.initial ? ' (edited)' : '';
    const name = binding.kind === 'text' ? 'Text' : (binding.attribute ?? 'attribute');
    const sameName = bindings.filter(
      (other) => other.kind === binding.kind && other.attribute === binding.attribute,
    );
    return (sameName.length > 1 ? `${name}: ${entry?.key ?? '?'}` : name) + suffix;
  };

  const saveDraft = ({ context, entry, isFallback, value }: Draft): AppliedEdit => {
    const { lng, ns, key, usedLng } = entry;
    const fallback = isFallback && usedLng ? { fallbackLng: usedLng } : {};
    context.store.save({ lng, ns, key, value, ...fallback });
    return { lng, ns, key, value };
  };

  const renderEntry = (entry: RegistryEntry, context: DialogContext): HTMLElement[] => {
    const { lng, ns, key } = entry;
    const { i18n: instance, store } = context;
    const { isFallback, record, current, fallbackText, fallbackName, original } = entryTexts(
      instance,
      store,
      entry,
    );
    const reference = original ?? fallbackText ?? '';

    const originalLabel =
      original === undefined && fallbackText !== undefined
        ? `Original (${fallbackName})`
        : 'Original';
    const originalBox = el('div', {
      part: 'original',
      className: 'original',
      text: original ?? fallbackText ?? '—',
    });

    const textarea = el('textarea', { part: 'value' });
    const initial = record?.value ?? current ?? fallbackText ?? '';
    const draft = drafts.get(draftId(entry)) ?? {
      context,
      entry,
      isFallback,
      initial,
      value: initial,
    };
    drafts.set(draftId(entry), draft);
    textarea.value = draft.value;
    textarea.spellcheck = true;
    textarea.setAttribute('aria-label', 'Translation');

    const warning = el('p', { part: 'warning', className: 'warning' });
    const updateWarning = () => {
      warning.textContent = placeholderWarning(instance, reference, textarea.value);
      warning.hidden = warning.textContent === '';
    };
    textarea.addEventListener('input', () => {
      draft.value = textarea.value;
      updateWarning();
    });
    updateWarning();

    const save = () => {
      draft.value = textarea.value;
      // Everything typed in this dialog; with nothing typed, the shown text as it is.
      const unsaved = unsavedDrafts();
      const savedByContext = new Map<DialogContext, AppliedEdit[]>();
      for (const saving of unsaved.length > 0 ? unsaved : [draft]) {
        const saved = savedByContext.get(saving.context) ?? [];
        saved.push(saveDraft(saving));
        savedByContext.set(saving.context, saved);
      }
      close();
      savedByContext.forEach((edits, { showEdits }) => showEdits(edits));
    };
    const revert = () => {
      const reverted = store.get(lng, ns, key);
      store.revert(lng, ns, key);
      drafts.delete(draftId(entry));
      const keepOpen = unsavedDrafts().length > 0;
      if (!keepOpen) close();
      if (reverted) context.showEdits([{ lng, ns, key, value: sourceText(reverted) }]);
      if (keepOpen) render();
    };

    textarea.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        save();
      }
    });

    const revertButton = button('Revert to original', 'revert', { onClick: revert });
    revertButton.disabled = !record;

    const parts = [
      renderDetails(entry),
      noticeFor(entry, isFallback),
      record?.stale
        ? el('p', {
            part: 'stale',
            className: 'notice',
            text: 'The original text has changed since this edit. Save to keep your translation, or revert to use the new original.',
          })
        : null,
      el('label', { text: originalLabel }),
      originalBox,
      el('label', { text: 'Translation' }),
      textarea,
      warning,
      el(
        'div',
        { className: 'buttons' },
        revertButton,
        el('span', { className: 'spacer' }),
        button('Cancel', 'cancel', { onClick: cancel }),
        button('Save', 'save', { className: 'primary', onClick: save }),
      ),
    ];
    return parts.filter((part): part is HTMLElement => part !== null);
  };

  const renderPicker = (): HTMLElement => {
    const picker = el('div', { className: 'picker' });
    bindings.forEach((binding, index) => {
      const select = () => {
        selectedIndex = index;
        render();
      };
      const pickButton = button(pickerLabel(binding), 'pick', { onClick: select });
      pickButton.setAttribute('aria-pressed', String(index === selectedIndex));
      picker.append(pickButton);
    });
    return picker;
  };

  const renderUnavailable = (): HTMLElement[] => [
    el('p', {
      className: 'notice',
      text: "This string's details are no longer available. Reload the page to edit it.",
    }),
    el('div', { className: 'buttons' }, button('Cancel', 'cancel', { onClick: cancel })),
  ];

  const render = () => {
    dialog.replaceChildren(el('h2', { text: 'Edit translation' }));
    if (bindings.length > 1) dialog.append(renderPicker());
    const binding = bindings[selectedIndex];
    const entry = binding ? registry.get(binding.id) : undefined;
    const context = entry && ctx.contextFor(entry);
    dialog.append(...(context ? renderEntry(entry, context) : renderUnavailable()));
    dialog.querySelector('textarea')?.focus();
  };

  dialog.addEventListener('keydown', (event) => {
    // While composing (e.g. Japanese input), Escape only cancels the composition.
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      cancel();
    }
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    cancel();
  });

  root.append(dialog);
  render();
  showDialog(dialog);
  dialog.querySelector('textarea')?.focus();
  return dialog;
}
