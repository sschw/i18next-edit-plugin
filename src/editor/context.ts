import type { i18n } from 'i18next';
import type { ResolvedOptions } from '../types';
import type { AppliedEdit, EditRecord, EditStore } from './edits';
import { buildFile, type BuiltFile } from './exporter';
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
 * so each of their stores has all the edits: an edit counts for the instance that uses its
 * namespace.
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

/**
 * Builds the file for `(lng, ns)`. When its instance has no source for it (at most the edits
 * themselves), it may belong to any instance with the same storage key: the one that finds the
 * original is used.
 */
export async function buildContextFile(
  contexts: EditContext[],
  file: { context: EditContext; lng: string; ns: string },
): Promise<BuiltFile> {
  const { context, lng, ns } = file;
  const hasEdits = ({ store }: EditContext) =>
    store.list().some((record) => record.lng === lng && record.ns === ns);
  const hasSource = context.i18n.hasResourceBundle(lng, ns) && !context.store.hasOnlyEdits(lng, ns);
  const siblings = hasSource
    ? []
    : contexts.filter(
        (other) =>
          other !== context &&
          other.options.storageKey === context.options.storageKey &&
          hasEdits(other),
      );

  const withoutOriginal: BuiltFile[] = [];
  const errors: unknown[] = [];
  for (const { i18n, store, options } of [context, ...siblings]) {
    try {
      const built = await buildFile(i18n, store, lng, ns, options);
      if (built.hasOriginal) return built;
      withoutOriginal.push(built);
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) throw errors[0];
  // Prefer the file with the note that an original may exist.
  return withoutOriginal.find((built) => built.editsOnly) ?? withoutOriginal[0]!;
}
