import type { i18n } from 'i18next';
import type { Registry, RegistryEntry } from '../../types';
import type { EditRecord, EditStore } from '../edits';
import { stringResource } from '../i18n-utils';
import type { Binding } from '../scanner';
import { diffTemplateTokens } from '../template';
import { button, el } from './dom';

/** Everything the dialog shows about one translation. */
interface EntryTexts {
  /** The value is shown from `usedLng` because it's missing in `lng`. */
  isFallback: boolean;
  record: EditRecord | undefined;
  /** Current value in i18next for `lng`. */
  current: string | undefined;
  fallbackText: string | undefined;
  /** Value before the first edit. */
  original: string | undefined;
}

function entryTexts(instance: i18n, store: EditStore, entry: RegistryEntry): EntryTexts {
  const { lng, ns, key, usedLng } = entry;
  const record = store.get(lng, ns, key);
  const current = stringResource(instance, lng, ns, key);
  return {
    isFallback: !entry.missing && usedLng !== undefined && usedLng !== lng,
    record,
    current,
    fallbackText: usedLng ? stringResource(instance, usedLng, ns, key) : undefined,
    original: record ? record.original : current,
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
  i18n: i18n;
  registry: Registry;
  store: EditStore;
  bindings: Binding[];
  onSaved(edit: EditRecord): void;
}): HTMLDialogElement {
  const { root, i18n: instance, registry, store, bindings } = ctx;
  root.querySelector('dialog[data-part="dialog"]')?.remove();

  const dialog = el('dialog', { part: 'dialog' });
  dialog.setAttribute('aria-label', 'Edit translation');
  let selectedIndex = 0;

  const close = () => {
    if (dialog.open) dialog.close();
    dialog.remove();
  };

  const pickerLabel = (binding: Binding) => {
    if (binding.kind === 'attribute') return binding.attribute ?? 'attribute';
    const textBindings = bindings.filter((other) => other.kind === 'text').length;
    return textBindings > 1 ? `Text: ${registry.get(binding.id)?.key ?? '?'}` : 'Text';
  };

  const renderEntry = (entry: RegistryEntry): HTMLElement[] => {
    const { lng, ns, key, usedLng } = entry;
    const { isFallback, record, current, fallbackText, original } = entryTexts(
      instance,
      store,
      entry,
    );
    const reference = original ?? fallbackText ?? '';

    const originalLabel =
      original === undefined && fallbackText !== undefined ? `Original (${usedLng})` : 'Original';
    const originalBox = el('div', {
      part: 'original',
      className: 'original',
      text: original ?? fallbackText ?? '—',
    });

    const textarea = el('textarea', { part: 'value' });
    textarea.value = record?.value ?? current ?? (entry.missing ? '' : (fallbackText ?? ''));
    textarea.spellcheck = true;
    textarea.setAttribute('aria-label', 'Translation');

    const warning = el('p', { part: 'warning', className: 'warning' });
    const updateWarning = () => {
      warning.textContent = placeholderWarning(instance, reference, textarea.value);
      warning.hidden = warning.textContent === '';
    };
    textarea.addEventListener('input', updateWarning);
    updateWarning();

    const save = () => {
      const saved = store.save({
        lng,
        ns,
        key,
        value: textarea.value,
        ...(isFallback && usedLng ? { fallbackLng: usedLng } : {}),
      });
      close();
      ctx.onSaved(saved);
    };
    const revert = () => {
      const reverted = store.get(lng, ns, key);
      store.revert(lng, ns, key);
      close();
      if (reverted) ctx.onSaved({ ...reverted, value: reverted.original ?? '' });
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
        button('Cancel', 'cancel', { onClick: close }),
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
    el('div', { className: 'buttons' }, button('Cancel', 'cancel', { onClick: close })),
  ];

  const render = () => {
    dialog.replaceChildren(el('h2', { text: 'Edit translation' }));
    if (bindings.length > 1) dialog.append(renderPicker());
    const binding = bindings[selectedIndex];
    const entry = binding ? registry.get(binding.id) : undefined;
    dialog.append(...(entry ? renderEntry(entry) : renderUnavailable()));
    dialog.querySelector('textarea')?.focus();
  };

  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });

  root.append(dialog);
  render();
  showDialog(dialog);
  dialog.querySelector('textarea')?.focus();
  return dialog;
}
