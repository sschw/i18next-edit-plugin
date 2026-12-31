import type { EditPluginOptions, ResolvedOptions } from '../types';

/** Fills in the defaults of the options that the editor uses. */
export function resolveOptions(options: EditPluginOptions): ResolvedOptions {
  return {
    filePath: options.filePath ?? '{{lng}}/{{ns}}.json',
    fileName: options.fileName ?? '{{lng}}-{{ns}}.json',
    sortKeys: options.sortKeys ?? false,
    storageKey: options.storageKey ?? 'i18next-edit',
    attributes: options.attributes ?? ['title', 'placeholder', 'alt', 'aria-label', 'value'],
    loadSource: options.loadSource,
    onEdit: options.onEdit,
    languages: options.languages,
    format: options.format,
  };
}
