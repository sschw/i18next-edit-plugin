import type { i18n } from 'i18next';
import { getStorage } from '../core/storage';
import { bundleId, storeData, stringResource } from './i18n-utils';

export interface EditRecord {
  lng: string;
  ns: string;
  key: string;
  value: string;
  original: string | undefined;
  fallbackLng?: string;
  updatedAt: number;
  /** The source changed since this edit. Derived from the loaded source, never stored. */
  stale?: boolean;
  /** The source's current text while `stale` (`undefined`: the key was removed). Never stored. */
  source?: string;
}

/** A text that changed in i18next; `undefined` when the key was removed again. */
export interface AppliedEdit {
  lng: string;
  ns: string;
  key: string;
  value: string | undefined;
}

export interface EditStore {
  list(): EditRecord[];
  get(lng: string, ns: string, key: string): EditRecord | undefined;
  save(
    e: Omit<EditRecord, 'updatedAt' | 'stale' | 'source' | 'original'> & { original?: string },
  ): EditRecord;
  revert(lng: string, ns: string, key: string): void;
  /** Returns the texts that are shown again. */
  discardAll(): AppliedEdit[];
  changeCount(): number;
  /** The bundle in i18next was created by edits alone; the app never loaded the real file. */
  hasOnlyEdits(lng: string, ns: string): boolean;
  readonly persistent: boolean;
  subscribe(fn: () => void): () => void;
  /** Adopts what another store changed in the shared storage or the shared local changes. */
  sync(): void;
  /** Reports texts on this page that changed because of `sync` or another tab. */
  onRemoteEdits(fn: (edits: AppliedEdit[]) => void): () => void;
  dispose(): void;
}

type Records = Map<string, EditRecord>;

/** Changes of this page that are not in the browser's storage (yet). */
export interface LocalChanges {
  /** The edit per record id, or `undefined` if it was removed. */
  unsaved: Map<string, EditRecord | undefined>;
  writeFailed: boolean;
}

export const createLocalChanges = (): LocalChanges => ({ unsaved: new Map(), writeFailed: false });

/**
 * The edit last written into i18next per key, for the whole page: i18next can hold on to the
 * app's own resource objects, so a second instance or a reload may read our edit back as if
 * it came from the source. By storage key as well, as each has its own edits.
 */
const writtenValues = new Map<string, string>();

const recordId = (lng: string, ns: string, key: string) => `${lng}\u0000${ns}\u0000${key}`;

function isRecord(value: unknown): value is EditRecord {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.lng === 'string' &&
    typeof candidate.ns === 'string' &&
    typeof candidate.key === 'string' &&
    typeof candidate.value === 'string' &&
    (candidate.original === undefined || typeof candidate.original === 'string')
  );
}

/** An edit is stale when the loaded source neither matches the edit nor what it replaced. */
function isStale(record: EditRecord, current: string | undefined): boolean {
  return current !== record.value && current !== record.original;
}

/** Drops the fields derived per tab from the loaded source, which are never stored. */
function withoutDerived({ stale: _stale, source: _source, ...record }: EditRecord): EditRecord {
  return record;
}

/**
 * Deletes the leaf at `keyParts` the way i18next resolves keys: the longest
 * flat key first (`"a.b"`), then nested objects (`a` → `b`).
 */
function removeLeaf(
  object: Record<string, unknown>,
  keyParts: string[],
  keySeparator: string,
): boolean {
  for (let length = keyParts.length; length >= 1; length--) {
    const candidate = keyParts.slice(0, length).join(keySeparator);
    if (!(candidate in object)) continue;
    const child = object[candidate];
    const childIsObject = typeof child === 'object' && child !== null;
    if (length === keyParts.length) {
      if (childIsObject) continue;
      delete object[candidate];
      return true;
    }
    if (
      childIsObject &&
      removeLeaf(child as Record<string, unknown>, keyParts.slice(length), keySeparator)
    ) {
      return true;
    }
  }
  return false;
}

/** Deletes one leaf from the resource store, resolving the key like i18next does. */
function deleteResource(instance: i18n, lng: string, ns: string, key: string): void {
  const bundle = storeData(instance)?.[lng]?.[ns];
  if (!bundle || typeof bundle !== 'object') return;
  const resources = bundle as Record<string, unknown>;
  const keySeparator = instance.options.keySeparator ?? '.';
  if (keySeparator === false) {
    delete resources[key];
    return;
  }
  removeLeaf(resources, key.split(keySeparator), keySeparator);
}

/**
 * Keeps the translator's edits: applies them to i18next, stores them in
 * localStorage (merged with other tabs) and re-applies them when bundles load.
 * Stores on the same page share `changes`, so that they agree even without usable storage.
 */
export function createEditStore(
  instance: i18n,
  storageKey: string,
  ...storageArg: [storage?: Storage | undefined, changes?: LocalChanges]
): EditStore {
  // An explicit `undefined` means "no storage"; omitting the argument uses localStorage.
  const storage = storageArg.length > 0 ? storageArg[0] : getStorage('local');
  const itemKey = `${storageKey}:edits`;
  let records: Records = new Map();
  const listeners = new Set<() => void>();
  const remoteListeners = new Set<(edits: AppliedEdit[]) => void>();
  const changes = storageArg[1] ?? createLocalChanges();
  const { unsaved } = changes;
  /** True while this store writes to i18next, so its own `added` events are ignored. */
  let isWritingToI18next = false;
  /** Source text of each edited key as loaded in this tab, before the edit was applied. */
  const sourceValues = new Map<string, string | undefined>();
  /** Bundles that exist in i18next only because an edit was written into them. */
  const editsOnlyBundles = new Set<string>();

  const writtenId = (id: string) => `${storageKey}\u0000${id}`;

  const notify = () => listeners.forEach((listener) => listener());

  const writeToI18next = (action: () => void) => {
    isWritingToI18next = true;
    try {
      action();
    } finally {
      isWritingToI18next = false;
    }
  };

  const applyEdit = ({ lng, ns, key, value }: EditRecord) => {
    if (!instance.hasResourceBundle(lng, ns)) editsOnlyBundles.add(bundleId(lng, ns));
    writtenValues.set(writtenId(recordId(lng, ns, key)), value);
    writeToI18next(() => instance.addResource(lng, ns, key, value));
  };

  const hasOnlyEdits = (lng: string, ns: string) =>
    instance.hasResourceBundle(lng, ns) && editsOnlyBundles.has(bundleId(lng, ns));

  /** Whether i18next holds the real source, so its values can be compared with edits. */
  const isSourceLoaded = (lng: string, ns: string) =>
    instance.hasResourceBundle(lng, ns) && !hasOnlyEdits(lng, ns);

  /** Sets the derived fields from the source text this tab has seen. */
  const updateStale = (record: EditRecord) => {
    const id = recordId(record.lng, record.ns, record.key);
    delete record.stale;
    delete record.source;
    if (!sourceValues.has(id)) return;
    const source = sourceValues.get(id);
    record.stale = isStale(record, source);
    if (record.stale) record.source = source;
  };

  const readStored = (): Records | undefined => {
    if (!storage) return undefined;
    try {
      const raw = storage.getItem(itemKey);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      const stored: Records = new Map();
      if (Array.isArray(parsed)) {
        for (const candidate of parsed) {
          if (!isRecord(candidate)) continue;
          stored.set(
            recordId(candidate.lng, candidate.ns, candidate.key),
            withoutDerived(candidate),
          );
        }
      }
      return stored;
    } catch {
      return undefined;
    }
  };

  /** Puts the source's value back into i18next: the current one if this tab has seen it. */
  const restoreOriginal = (record: EditRecord): AppliedEdit => {
    const id = recordId(record.lng, record.ns, record.key);
    const original = sourceValues.has(id) ? sourceValues.get(id) : record.original;
    sourceValues.delete(id);
    const restored = { lng: record.lng, ns: record.ns, key: record.key, value: original };
    // An edit for a bundle this tab never loaded was never applied here; writing the
    // original would create a partial bundle and stop i18next from loading the real one.
    if (!instance.hasResourceBundle(record.lng, record.ns)) return restored;
    writtenValues.delete(writtenId(id));
    writeToI18next(() => {
      if (original === undefined) {
        deleteResource(instance, record.lng, record.ns, record.key);
      } else {
        instance.addResource(record.lng, record.ns, record.key, original);
      }
    });
    return restored;
  };

  /** Makes `next` the current set of edits, updating i18next for every difference. */
  const replaceRecords = (next: Records): { changed: boolean; edits: AppliedEdit[] } => {
    const edits: AppliedEdit[] = [];
    let changed = false;
    for (const [key, record] of records) {
      if (!next.has(key)) {
        edits.push(restoreOriginal(record));
        changed = true;
      }
    }
    for (const [key, incoming] of next) {
      const current = records.get(key);
      const { lng, ns } = incoming;
      if (!current && isSourceLoaded(lng, ns)) {
        const loaded = stringResource(instance, lng, ns, incoming.key);
        // Instances can share resource objects: reading back an edit says nothing about the source.
        if (loaded === undefined || writtenValues.get(writtenId(key)) !== loaded) {
          sourceValues.set(key, loaded);
        }
      }
      updateStale(incoming);
      if (current && current.value === incoming.value) {
        if (Boolean(current.stale) !== Boolean(incoming.stale)) changed = true;
        continue;
      }
      if (instance.hasResourceBundle(lng, ns)) applyEdit(incoming);
      edits.push({ lng, ns, key: incoming.key, value: incoming.value });
      changed = true;
    }
    records = next;
    return { changed, edits };
  };

  /** Stored state with this page's not-yet-written changes laid over it. */
  const storedWithLocalChanges = (): Records => {
    // Without readable storage, the edits known here are the best starting point.
    const next = readStored() ?? new Map(records);
    for (const [id, record] of unsaved) {
      // A copy: every store derives its own `stale` and `source`.
      if (record) next.set(id, withoutDerived(record));
      else next.delete(id);
    }
    return next;
  };

  /**
   * Merges local changes into what is stored (another tab may have saved
   * meanwhile), writes the result and adopts it.
   */
  const persist = () => {
    if (!storage) return;
    const next = storedWithLocalChanges();
    try {
      storage.setItem(itemKey, JSON.stringify([...next.values()].map(withoutDerived)));
    } catch {
      // Keep the pending changes and retry them on the next write.
      changes.writeFailed = true;
      return;
    }
    changes.writeFailed = false;
    unsaved.clear();
    replaceRecords(next);
  };

  /**
   * Applies stored edits for one loaded bundle. Edits whose source changed are flagged; edits
   * the source already contains are finished and dropped, so they can't override later changes.
   */
  const applyBundle = (lng: string, ns: string): boolean => {
    let changed = false;
    let hasLanded = false;
    const sourceLoaded = isSourceLoaded(lng, ns);
    for (const [id, record] of records) {
      if (record.lng !== lng || record.ns !== ns) continue;
      const loaded = stringResource(instance, lng, ns, record.key);
      if (loaded === record.value) {
        // Reading back our own edit says nothing about the source.
        if (!sourceLoaded || writtenValues.get(writtenId(id)) === loaded) continue;
        records.delete(id);
        sourceValues.delete(id);
        unsaved.set(id, undefined);
        hasLanded = true;
        continue;
      }
      if (sourceLoaded) {
        const wasStale = Boolean(record.stale);
        sourceValues.set(id, loaded);
        updateStale(record);
        if (Boolean(record.stale) !== wasStale) changed = true;
      }
      applyEdit(record);
    }
    if (hasLanded) persist();
    return changed || hasLanded;
  };

  /** Applies edits to every bundle that is already loaded. */
  const applyLoadedBundles = () => {
    let changed = false;
    const seen = new Set<string>();
    for (const record of records.values()) {
      const id = bundleId(record.lng, record.ns);
      if (seen.has(id) || !instance.hasResourceBundle(record.lng, record.ns)) continue;
      seen.add(id);
      changed = applyBundle(record.lng, record.ns) || changed;
    }
    if (changed) notify();
  };

  const onLoaded = (loaded: Record<string, Record<string, unknown> | string[]>) => {
    let changed = false;
    for (const [lng, namespaces] of Object.entries(loaded ?? {})) {
      const nsList = Array.isArray(namespaces) ? namespaces : Object.keys(namespaces ?? {});
      for (const ns of nsList) changed = applyBundle(lng, ns) || changed;
    }
    if (changed) notify();
  };

  /** The app added resources itself (e.g. `addResourceBundle` after a dynamic import). */
  const onAdded = (lng: string, ns: string, resources?: unknown) => {
    if (isWritingToI18next) return;
    // A string here is the key of a single `addResource`, not a whole bundle.
    if (typeof resources !== 'string') editsOnlyBundles.delete(bundleId(lng, ns));
    if (applyBundle(lng, ns)) notify();
  };

  const adoptStored = () => {
    // Lay this tab's unwritten changes over the new stored state so they survive.
    const { changed, edits } = replaceRecords(storedWithLocalChanges());
    if (changed) notify();
    const shown = edits.filter(({ lng, ns }) => instance.hasResourceBundle(lng, ns));
    if (shown.length > 0) remoteListeners.forEach((listener) => listener(shown));
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === itemKey) adoptStored();
  };

  records = storedWithLocalChanges();
  applyLoadedBundles();
  instance.on('loaded', onLoaded);
  instance.on('initialized', applyLoadedBundles);
  instance.store?.on('added', onAdded);
  globalThis.addEventListener?.('storage', onStorage);

  return {
    list: () => [...records.values()],
    get: (lng, ns, key) => records.get(recordId(lng, ns, key)),
    save(edit) {
      const key = recordId(edit.lng, edit.ns, edit.key);
      const existing = records.get(key);
      if (!existing && isSourceLoaded(edit.lng, edit.ns)) {
        const loaded = stringResource(instance, edit.lng, edit.ns, edit.key);
        sourceValues.set(key, edit.original ?? loaded);
      }
      const record: EditRecord = {
        lng: edit.lng,
        ns: edit.ns,
        key: edit.key,
        value: edit.value,
        // Saving on top of a changed source accepts that source as the new original.
        original: sourceValues.has(key)
          ? sourceValues.get(key)
          : existing
            ? existing.original
            : edit.original,
        updatedAt: Date.now(),
      };
      const fallbackLng = edit.fallbackLng ?? existing?.fallbackLng;
      if (fallbackLng) record.fallbackLng = fallbackLng;
      updateStale(record);
      records.set(key, record);
      applyEdit(record);
      unsaved.set(key, record);
      persist();
      notify();
      return records.get(key) ?? record;
    },
    revert(lng, ns, keyName) {
      const key = recordId(lng, ns, keyName);
      const record = records.get(key);
      if (!record) return;
      records.delete(key);
      restoreOriginal(record);
      unsaved.set(key, undefined);
      persist();
      notify();
    },
    discardAll() {
      const restored: AppliedEdit[] = [];
      for (const [key, record] of records) {
        restored.push(restoreOriginal(record));
        unsaved.set(key, undefined);
      }
      records.clear();
      persist();
      notify();
      return restored;
    },
    changeCount: () =>
      [...records.values()].filter((record) => record.value !== record.original).length,
    hasOnlyEdits,
    get persistent() {
      return storage !== undefined && !changes.writeFailed;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    sync: adoptStored,
    onRemoteEdits(listener) {
      remoteListeners.add(listener);
      return () => remoteListeners.delete(listener);
    },
    dispose() {
      instance.off('loaded', onLoaded);
      instance.off('initialized', applyLoadedBundles);
      instance.store?.off('added', onAdded);
      globalThis.removeEventListener?.('storage', onStorage);
      listeners.clear();
      remoteListeners.clear();
    },
  };
}
