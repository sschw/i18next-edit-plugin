import { vi } from 'vitest';

export function fakeStorage(initial: Record<string, string> = {}): Storage & {
  setItem: ReturnType<typeof vi.fn>;
} {
  const data = new Map(Object.entries(initial));
  const s = {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => (data.has(k) ? (data.get(k) as string) : null),
    setItem: vi.fn((k: string, v: string) => void data.set(k, String(v))),
    removeItem: vi.fn((k: string) => void data.delete(k)),
    clear: () => data.clear(),
  };
  return s as unknown as Storage & { setItem: ReturnType<typeof vi.fn> };
}

export function throwingStorage(): Storage {
  const fail = () => {
    throw new DOMException('denied', 'SecurityError');
  };
  return {
    length: 0,
    key: fail,
    getItem: fail,
    setItem: fail,
    removeItem: fail,
    clear: fail,
  } as unknown as Storage;
}

/** Storage whose writes can be made to fail (e.g. QuotaExceededError) on demand. */
export function flakyStorage(): Storage & { failWrites: boolean } {
  const inner = fakeStorage();
  const s = {
    failWrites: false,
    get length() {
      return inner.length;
    },
    key: (i: number) => inner.key(i),
    getItem: (k: string) => inner.getItem(k),
    setItem(k: string, v: string) {
      if (s.failWrites) throw new DOMException('full', 'QuotaExceededError');
      inner.setItem(k, v);
    },
    removeItem: (k: string) => inner.removeItem(k),
    clear: () => inner.clear(),
  };
  return s as unknown as Storage & { failWrites: boolean };
}
