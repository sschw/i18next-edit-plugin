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
  stale?: boolean;
}

export interface EditStore {
  list(): EditRecord[];
  get(lng: string, ns: string, key: string): EditRecord | undefined;
  save(e: Omit<EditRecord, 'updatedAt' | 'stale' | 'original'> & { original?: string }): EditRecord;
  revert(lng: string, ns: string, key: string): void;
  discardAll(): void;
  changeCount(): number;
  readonly persistent: boolean;
  subscribe(fn: () => void): () => void;
  dispose(): void;
}

type Records = Map<string, EditRecord>;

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

/** `stale` is derived per tab from the loaded source, so it is never stored. */
function withoutStale({ stale: _stale, ...record }: EditRecord): EditRecord {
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
 */
export function createEditStore(
  instance: i18n,
  storageKey: string,
  ...storageArg: [storage?: Storage | undefined]
): EditStore {
  // An explicit `undefined` means "no storage"; omitting the argument uses localStorage.
  const storage = storageArg.length > 0 ? storageArg[0] : getStorage('local');
  const itemKey = `${storageKey}:edits`;
  let records: Records = new Map();
  const listeners = new Set<() => void>();
  let persistent = storage !== undefined;
  /** Local changes not yet merged into storage (other tabs may have written meanwhile). */
  const unsavedKeys = new Set<string>();
  const unsavedRemovals = new Set<string>();
  /** True while this store writes to i18next, so its own `added` events are ignored. */
  let isWritingToI18next = false;

  const notify = () => listeners.forEach((listener) => listener());

  const writeToI18next = (action: () => void) => {
    isWritingToI18next = true;
    try {
      action();
    } finally {
      isWritingToI18next = false;
    }
  };

  const applyValue = (record: EditRecord, value: string) =>
    writeToI18next(() => instance.addResource(record.lng, record.ns, record.key, value));

  const readStored = (): Records | undefined => {
    if (!storage) return undefined;
    try {
      const raw = storage.getItem(itemKey);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      const stored: Records = new Map();
      if (Array.isArray(parsed)) {
        for (const candidate of parsed) {
          if (!isRecord(candidate)) continue;
          stored.set(recordId(candidate.lng, candidate.ns, candidate.key), withoutStale(candidate));
        }
      }
      return stored;
    } catch {
      return undefined;
    }
  };

  /** Puts the original value back into i18next. */
  const restoreOriginal = (record: EditRecord) => {
    // An edit for a bundle this tab never loaded was never applied here; writing the
    // original would create a partial bundle and stop i18next from loading the real one.
    if (!instance.hasResourceBundle(record.lng, record.ns)) return;
    writeToI18next(() => {
      if (record.original === undefined) {
        deleteResource(instance, record.lng, record.ns, record.key);
      } else {
        instance.addResource(record.lng, record.ns, record.key, record.original);
      }
    });
  };

  /** Makes `next` the current set of edits, updating i18next for every difference. */
  const replaceRecords = (next: Records): boolean => {
    let changed = false;
    for (const [key, record] of records) {
      if (!next.has(key)) {
        restoreOriginal(record);
        changed = true;
      }
    }
    for (const [key, incoming] of next) {
      const current = records.get(key);
      if (current) {
        if (current.stale !== undefined) incoming.stale = current.stale;
        else delete incoming.stale;
      }
      if (current && current.value === incoming.value) continue;
      if (instance.hasResourceBundle(incoming.lng, incoming.ns)) {
        if (!current) {
          const loaded = stringResource(instance, incoming.lng, incoming.ns, incoming.key);
          incoming.stale = isStale(incoming, loaded);
        }
        applyValue(incoming, incoming.value);
      }
      changed = true;
    }
    records = next;
    return changed;
  };

  /** Stored state with this tab's not-yet-written changes laid over it. */
  const storedWithLocalChanges = (): Records => {
    const stored = readStored() ?? new Map<string, EditRecord>();
    for (const key of unsavedRemovals) stored.delete(key);
    for (const key of unsavedKeys) {
      const record = records.get(key);
      if (record) stored.set(key, record);
    }
    return stored;
  };

  const clearUnsaved = () => {
    unsavedKeys.clear();
    unsavedRemovals.clear();
  };

  /**
   * Merges local changes into what is stored (another tab may have saved
   * meanwhile), writes the result and adopts it.
   */
  const persist = () => {
    if (!storage) {
      clearUnsaved();
      return;
    }
    const next = storedWithLocalChanges();
    try {
      storage.setItem(itemKey, JSON.stringify([...next.values()].map(withoutStale)));
    } catch {
      // Keep the pending changes and retry them on the next write.
      persistent = false;
      return;
    }
    persistent = true;
    clearUnsaved();
    replaceRecords(next);
  };

  /** Applies stored edits for one loaded bundle, flagging edits whose source changed. */
  const applyBundle = (lng: string, ns: string): boolean => {
    let changed = false;
    for (const record of records.values()) {
      if (record.lng !== lng || record.ns !== ns) continue;
      const loaded = stringResource(instance, lng, ns, record.key);
      const stale = isStale(record, loaded);
      if (stale !== Boolean(record.stale)) changed = true;
      record.stale = stale;
      if (loaded !== record.value) applyValue(record, record.value);
    }
    return changed;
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
  const onAdded = (lng: string, ns: string) => {
    if (isWritingToI18next) return;
    if (applyBundle(lng, ns)) notify();
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== itemKey) return;
    // Lay this tab's unwritten changes over the new stored state so they survive.
    if (replaceRecords(storedWithLocalChanges())) notify();
  };

  records = readStored() ?? new Map();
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
      const record: EditRecord = {
        lng: edit.lng,
        ns: edit.ns,
        key: edit.key,
        value: edit.value,
        original: existing
          ? existing.original
          : (edit.original ?? stringResource(instance, edit.lng, edit.ns, edit.key)),
        updatedAt: Date.now(),
      };
      const fallbackLng = edit.fallbackLng ?? existing?.fallbackLng;
      if (fallbackLng) record.fallbackLng = fallbackLng;
      if (existing?.stale) record.stale = true;
      records.set(key, record);
      applyValue(record, record.value);
      unsavedRemovals.delete(key);
      unsavedKeys.add(key);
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
      unsavedKeys.delete(key);
      unsavedRemovals.add(key);
      persist();
      notify();
    },
    discardAll() {
      for (const [key, record] of records) {
        restoreOriginal(record);
        unsavedKeys.delete(key);
        unsavedRemovals.add(key);
      }
      records.clear();
      persist();
      notify();
    },
    changeCount: () =>
      [...records.values()].filter((record) => record.value !== record.original).length,
    get persistent() {
      return persistent;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      instance.off('loaded', onLoaded);
      instance.off('initialized', applyLoadedBundles);
      instance.store?.off('added', onAdded);
      globalThis.removeEventListener?.('storage', onStorage);
      listeners.clear();
    },
  };
}
