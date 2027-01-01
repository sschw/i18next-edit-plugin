import type { i18n } from 'i18next';
import type { ResolvedOptions } from '../types';
import type { EditStore } from './edits';
import { bundleId } from './i18n-utils';
import {
  defaultKeyPath,
  detectFormat,
  type JsonPath,
  resolveKeyPath,
  setValue,
  siblingKeys,
  sortDocument,
} from './json/document';
import { resolveSource, type SourceFile } from './source';
import { fillTemplate } from './template';

export interface ChangedFile {
  lng: string;
  ns: string;
  changes: number;
  stale: number;
}

export interface BuiltFile {
  lng: string;
  ns: string;
  path: string;
  fileName: string;
  content: string;
  approximate: boolean;
  /** The original was read. Otherwise the file doesn't exist yet or is unavailable. */
  hasOriginal: boolean;
  /** The original wasn't found and may exist: the file must not replace an existing one. */
  editsOnly: boolean;
  /** Keys whose edit could not be written into this file (e.g. the path conflicts with the source). */
  skipped: string[];
}

const BOM = '\uFEFF';

const compareStrings = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Sorts by language, then namespace. */
export const compareFiles = (a: ChangedFile, b: ChangedFile) =>
  compareStrings(a.lng, b.lng) || compareStrings(a.ns, b.ns);

export function listChangedFiles(store: Pick<EditStore, 'list'>): ChangedFile[] {
  const filesById = new Map<string, ChangedFile>();
  for (const record of store.list()) {
    if (record.value === record.original) continue;
    const fileKey = bundleId(record.lng, record.ns);
    const file = filesById.get(fileKey) ?? { lng: record.lng, ns: record.ns, changes: 0, stale: 0 };
    file.changes++;
    if (record.stale) file.stale++;
    filesById.set(fileKey, file);
  }
  return [...filesById.values()].sort(compareFiles);
}

/**
 * Builds the complete, drop-in replacement file for `(lng, ns)` with all edits applied.
 * Rejects when the original is known to have content but can't be read: the result would
 * silently drop every other translation.
 */
export async function buildFile(
  instance: i18n,
  store: EditStore,
  lng: string,
  ns: string,
  options: ResolvedOptions,
): Promise<BuiltFile> {
  const keySeparator = instance.options.keySeparator ?? '.';
  const path = fillTemplate(options.filePath, lng, ns);
  const source = await resolveSource(instance, lng, ns, options, undefined, store.hasOnlyEdits);
  const format = detectFormat(source.text, options.format);

  // Another language's file tells where a key that is new in this file belongs.
  const referenceFiles = new Map<string, Promise<SourceFile>>();
  const referenceText = async (referenceLng: string) => {
    let pending = referenceFiles.get(referenceLng);
    if (!pending) {
      pending = resolveSource(instance, referenceLng, ns, options, undefined, store.hasOnlyEdits);
      referenceFiles.set(referenceLng, pending);
    }
    return (await pending).text.replace(/^\uFEFF/, '');
  };

  // Edit without a byte-order mark (offsets stay simple) and put it back afterwards.
  const bom = source.text.startsWith(BOM) ? BOM : '';
  let text = source.text.slice(bom.length);
  const skipped: string[] = [];
  const edits = store
    .list()
    .filter((record) => record.lng === lng && record.ns === ns && record.value !== record.original);

  const hasNoSource = source.origin === 'missing' || source.origin === 'unavailable';
  if (hasNoSource && edits.some((edit) => edit.original !== undefined)) {
    throw new Error(
      `The original file ${path} could not be loaded, so the export would contain only the edited keys. ` +
        'Open a page that uses these translations and export again.',
    );
  }

  for (const edit of edits) {
    try {
      const existingPath = resolveKeyPath(text, edit.key, keySeparator);
      if (existingPath) {
        text = setValue(text, existingPath, edit.value, format);
        continue;
      }
      const referenceLng = edit.fallbackLng ?? instance.languages?.find((other) => other !== lng);
      const reference = referenceLng ? await referenceText(referenceLng) : undefined;
      const newPath =
        (reference && resolveKeyPath(reference, edit.key, keySeparator)) ||
        defaultKeyPath(edit.key, keySeparator);
      const referenceOrder = reference
        ? (insertPath: JsonPath) => siblingKeys(reference, insertPath)
        : undefined;
      text = setValue(text, newPath, edit.value, format, referenceOrder);
    } catch {
      // One unwritable edit must not block the rest of the file.
      skipped.push(edit.key);
    }
  }
  if (options.sortKeys) text = sortDocument(text, format);

  return {
    lng,
    ns,
    path,
    fileName: fillTemplate(options.fileName, lng, ns),
    content: bom + text,
    approximate: source.approximate,
    hasOriginal: !hasNoSource,
    editsOnly: source.origin === 'unavailable',
    skipped,
  };
}
