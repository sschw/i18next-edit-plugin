import type { i18n } from 'i18next';
import type { ResolvedOptions } from '../types';
import type { AppliedEdit, EditRecord, EditStore } from './edits';
import { bundleId } from './i18n-utils';

/** One i18next instance on the page, with everything the editor needs to edit its texts. */
export interface EditContext {
  i18n: i18n;
  store: EditStore;
  options: ResolvedOptions;
  /** Makes the page show edits that were just written to (or removed from) i18next. */
  showEdits(edits: AppliedEdit[]): void;
}

/**
 * The pending edits of every instance, each listed once. Instances usually share a storage key,
 * so a store also holds copies of its siblings' edits, which may be outdated: an edit counts
 * only for the instance that uses its namespace.
 */
export function pendingEdits(
  contexts: EditContext[],
): { context: EditContext; records: EditRecord[] }[] {
  const seen = new Set<string>();
  const hasSource = ({ i18n, store }: EditContext, { lng, ns }: EditRecord) =>
    i18n.hasResourceBundle(lng, ns) && !store.hasOnlyEdits(lng, ns);

  return contexts.map((context) => {
    const { storageKey } = context.options;
    const siblings = contexts.filter((other) => other.options.storageKey === storageKey);
    const records = context.store.list().filter((record) => {
      const owner =
        siblings.find((other) => hasSource(other, record)) ??
        siblings.find((other) => other.i18n.hasResourceBundle(record.lng, record.ns));
      if (owner && owner !== context && !hasSource(context, record)) return false;
      const id = JSON.stringify([storageKey, bundleId(record.lng, record.ns), record.key]);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    return { context, records };
  });
}
