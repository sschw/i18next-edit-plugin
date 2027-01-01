import type { i18n } from 'i18next';
import type { Registry, ResolvedOptions } from '../types';
import type { AppliedEdit } from './edits';
import type { Scanner } from './scanner';

/**
 * Shows edits on the page: patches text nodes that contain exactly one of these
 * translations, then asks frameworks to re-render via `languageChanged`.
 */
export function rerender(
  ctx: { i18n: i18n; scanner: Scanner; registry: Registry; onEdit?: ResolvedOptions['onEdit'] },
  edits: AppliedEdit[],
): void {
  const { i18n: instance, scanner, registry } = ctx;
  for (const binding of scanner.allBindings()) {
    if (!binding.textNode) continue;
    const entry = registry.get(binding.id);
    if (!entry || (entry.i18n && entry.i18n !== instance)) continue;
    const isEdited = edits.some(
      (edit) => entry.lng === edit.lng && entry.ns === edit.ns && entry.key === edit.key,
    );
    if (!isEdited) continue;
    // Write the marked value: the scanner strips it and re-binds the node, so it stays editable.
    binding.textNode.nodeValue = instance.t(entry.key, {
      ...entry.params,
      ...(entry.defaultValue !== undefined && { defaultValue: entry.defaultValue }),
      ns: entry.ns,
      lng: entry.lng,
    });
  }
  instance.emit('languageChanged', instance.language);
  edits.forEach((edit) => ctx.onEdit?.(edit));
}
