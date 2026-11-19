import type { i18n } from 'i18next';
import type { Registry, ResolvedOptions } from '../types';
import type { Scanner } from './scanner';

/**
 * Shows an edit on the page: patches text nodes that contain exactly this
 * translation, then asks frameworks to re-render via `languageChanged`.
 */
export function rerender(
  ctx: { i18n: i18n; scanner: Scanner; registry: Registry; onEdit?: ResolvedOptions['onEdit'] },
  edit: { lng: string; ns: string; key: string; value: string },
): void {
  const { i18n: instance, scanner, registry } = ctx;
  for (const binding of scanner.allBindings()) {
    if (!binding.textNode) continue;
    const entry = registry.get(binding.id);
    const isEditedEntry = entry?.lng === edit.lng && entry.ns === edit.ns && entry.key === edit.key;
    if (!entry || !isEditedEntry) continue;
    // Write the marked value: the scanner strips it and re-binds the node, so it stays editable.
    binding.textNode.nodeValue = instance.t(entry.key, {
      ...entry.params,
      ns: entry.ns,
      lng: entry.lng,
    });
  }
  instance.emit('languageChanged', instance.language);
  ctx.onEdit?.(edit);
}
