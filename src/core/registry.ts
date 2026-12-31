import type { i18n } from 'i18next';
import type { Registry, RegistryEntry } from '../types';

interface StoredEntry {
  entry: RegistryEntry;
  signature: string;
}

function sortedParams(params: Record<string, unknown>): [string, unknown][] {
  return Object.keys(params)
    .sort()
    .map((name) => [name, params[name]]);
}

/** Identifies identical lookups so they share one id. */
function signatureOf(
  entry: Omit<RegistryEntry, 'id'>,
  instanceNumber: number | undefined,
): string | undefined {
  try {
    return JSON.stringify([
      instanceNumber,
      entry.key,
      entry.ns,
      entry.lng,
      entry.usedLng,
      entry.missing,
      entry.defaultValue,
      sortedParams(entry.params),
    ]);
  } catch {
    // Non-serialisable params (cyclic objects): never dedupe.
    return undefined;
  }
}

/** Remembers the details of each translated string, keeping the `max` most recently used. */
export function createRegistry(max = 5000): Registry {
  const idBySignature = new Map<string, number>();
  // A Map iterates in insertion order, so re-inserting an entry makes it the newest.
  const entriesById = new Map<number, StoredEntry>();
  let nextId = 0;
  const instances: i18n[] = [];

  const instanceNumber = (instance: i18n) => {
    if (!instances.includes(instance)) instances.push(instance);
    return instances.indexOf(instance);
  };

  const markRecentlyUsed = (id: number): StoredEntry | undefined => {
    const stored = entriesById.get(id);
    if (!stored) return undefined;
    entriesById.delete(id);
    entriesById.set(id, stored);
    return stored;
  };

  const evictOldest = () => {
    while (entriesById.size > max) {
      const [oldestId, oldest] = entriesById.entries().next().value as [number, StoredEntry];
      entriesById.delete(oldestId);
      idBySignature.delete(oldest.signature);
    }
  };

  return {
    instanceNumber,
    register(entry) {
      const signature =
        signatureOf(entry, entry.i18n && instanceNumber(entry.i18n)) ?? `#${nextId}`;
      const existingId = idBySignature.get(signature);
      if (existingId !== undefined && markRecentlyUsed(existingId)) return existingId;

      const id = nextId++;
      entriesById.set(id, { entry: { id, ...entry }, signature });
      idBySignature.set(signature, id);
      evictOldest();
      return id;
    },
    get(id) {
      return markRecentlyUsed(id)?.entry;
    },
    get size() {
      return entriesById.size;
    },
  };
}
