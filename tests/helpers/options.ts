import type { EditPluginOptions, ResolvedOptions } from '../../src/types';

export function opts(o: Partial<EditPluginOptions> = {}): ResolvedOptions {
  return {
    queryParam: 'i18n-edit',
    filePath: '{{lng}}/{{ns}}.json',
    fileName: '{{lng}}-{{ns}}.json',
    sortKeys: false,
    storageKey: 'i18next-edit',
    attributes: ['title', 'placeholder', 'alt', 'aria-label', 'value'],
    ...o,
  } as ResolvedOptions;
}
