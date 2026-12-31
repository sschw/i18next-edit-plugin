import type { i18n } from 'i18next';

/**
 * The language whose file an edit of a text shown in `lng` belongs to. That is `lng` itself,
 * except for a region the app neither offers nor has translations for (a `de-CH` browser on an
 * app with only `de`): then it is the closest base language.
 */
export function editLanguage(instance: i18n, lng: string, offered: string[] = []): string {
  const supported = instance.options.supportedLngs || [];
  const isUsed = (code: string) =>
    offered.includes(code) ||
    supported.includes(code) ||
    Object.keys(instance.getDataByLanguage(code) ?? {}).length > 0;

  for (let code = lng; code; code = code.replace(/(^|[-_])[^-_]*$/, '')) {
    if (isUsed(code)) return code;
  }
  return lng;
}
