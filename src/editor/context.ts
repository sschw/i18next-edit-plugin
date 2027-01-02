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

/** Whether the instance has loaded the namespace, and not just been given edits for it. */
const hasSource = ({ i18n, store }: EditContext, lng: string, ns: string) =>
  i18n.hasResourceBundle(lng, ns) && !store.hasOnlyEdits(lng, ns);

/** The instances that share their edits, newest first: it may have replaced the ones before. */
const newestFirst = (contexts: EditContext[], storageKey: string) =>
  contexts.filter(({ options }) => options.storageKey === storageKey).reverse();

/**
 * Whether the app has created `newer` in place of `older`, e.g. after a hot reload or when a
 * page navigates by swapping its body: both then have the same default namespace.
 */
export function replaces(newer: EditContext, older: EditContext): boolean {
  const identity = ({ i18n, options }: EditContext) =>
    JSON.stringify([options.storageKey, i18n.options.defaultNS]);
  return identity(newer) === identity(older);
}

/**
 * The pending edits of every instance, each listed once. Instances usually share a storage key,
 * so each of their stores has all the edits: an edit counts for the newest instance that uses
 * its namespace.
 */
export function pendingEdits(
  contexts: EditContext[],
): { context: EditContext; records: EditRecord[] }[] {
  const unowned = new Set<string>();

  return contexts.map((context) => {
    const { storageKey } = context.options;
    const sharing = newestFirst(contexts, storageKey);
    const records = context.store.list().filter(({ lng, ns, key }) => {
      const owner =
        sharing.find((other) => hasSource(other, lng, ns)) ??
        sharing.find((other) => other.i18n.hasResourceBundle(lng, ns));
      if (owner) return owner === context;
      const id = JSON.stringify([storageKey, bundleId(lng, ns), key]);
      if (unowned.has(id)) return false;
      unowned.add(id);
      return true;
    });
    return { context, records };
  });
}

/**
 * Builds the file for `(lng, ns)` with the newest instance that uses the namespace; if none has
 * it on this page, with any that finds the original. An original file is preferred to one rebuilt
 * from memory.
 */
export async function buildContextFile(
  contexts: EditContext[],
  file: { context: EditContext; lng: string; ns: string },
): Promise<BuiltFile> {
  const { lng, ns } = file;
  const sharing = newestFirst(contexts, file.context.options.storageKey);
  const users = sharing.filter((context) => hasSource(context, lng, ns));

  const built: BuiltFile[] = [];
  const errors: unknown[] = [];
  for (const { i18n, store, options } of users.length > 0 ? users : sharing) {
    try {
      const result = await buildFile(i18n, store, lng, ns, options);
      if (result.hasOriginal && !result.approximate) return result;
      built.push(result);
    } catch (error) {
      errors.push(error);
    }
  }
  const rebuilt = built.find(({ hasOriginal }) => hasOriginal);
  if (rebuilt) return rebuilt;
  if (errors.length > 0) throw errors[0];
  // Prefer the file with the note that an original may exist.
  return built.find(({ editsOnly }) => editsOnly) ?? built[0]!;
}
