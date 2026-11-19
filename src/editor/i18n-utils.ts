import type { i18n } from 'i18next';

/** Raw resource store: `data[lng][ns]` is the namespace's translation object. */
export type ResourceData = Record<string, Record<string, unknown>>;

/** Stable key for one `(lng, ns)` bundle, used as a Map key. */
export function bundleId(lng: string, ns: string): string {
  return `${lng}\u0000${ns}`;
}

/** The i18next resource store's data, which the public typings don't expose. */
export function storeData(instance: i18n): ResourceData | undefined {
  return (instance.store as unknown as { data?: ResourceData } | undefined)?.data;
}

/** A translation as stored in i18next, or `undefined` when it is missing or not a string. */
export function stringResource(
  instance: i18n,
  lng: string,
  ns: string,
  key: string,
): string | undefined {
  const value: unknown = instance.getResource(lng, ns, key);
  return typeof value === 'string' ? value : undefined;
}
