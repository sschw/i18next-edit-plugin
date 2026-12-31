import type { i18n } from 'i18next';

export interface EditPluginOptions {
  /** Force on/off. Default: on when the URL has `?<queryParam>`, remembered for the tab. */
  enabled?: boolean | (() => boolean);
  /** URL parameter that switches the editor on (`?i18n-edit`) or off (`?i18n-edit=0`). */
  queryParam?: string;
  /**
   * Returns the original file for `(lng, ns)`: raw JSON text (best, keeps exact order),
   * a parsed object, `null` when the file does not exist, or `undefined` to fall through.
   */
  loadSource?: (lng: string, ns: string) => Promise<string | object | null | undefined>;
  /** Path of a file inside the exported zip. Default `{{lng}}/{{ns}}.json`. */
  filePath?: string;
  /** Name of a single downloaded file. Default `{{lng}}-{{ns}}.json`. */
  fileName?: string;
  /** Formatting for generated files; detected from the source when available. */
  format?: { indent?: string | number; eol?: '\n' | '\r\n'; finalNewline?: boolean };
  /** Sort keys alphabetically in exported files instead of keeping the source order. */
  sortKeys?: boolean;
  /** localStorage key prefix for pending edits. Default `i18next-edit`. */
  storageKey?: string;
  /**
   * Called for every text that changed on the page (saved, reverted, discarded or edited in
   * another tab), e.g. to refresh UI that doesn't listen to i18next events. `value` is
   * `undefined` when a key that was new is removed again.
   */
  onEdit?: (edit: { lng: string; ns: string; key: string; value: string | undefined }) => void;
  /**
   * Starts the editor only once this resolves. For server-rendered pages: resolve it when the
   * page is hydrated, because the editor's markers would not match the server's HTML.
   */
  startWhen?: () => Promise<unknown>;
  /** Attributes scanned for translations. */
  attributes?: string[];
  /** Languages offered in the toolbar's language switch. */
  languages?: string[];
}

export type ResolvedOptions = Required<
  Omit<
    EditPluginOptions,
    'enabled' | 'queryParam' | 'startWhen' | 'loadSource' | 'onEdit' | 'languages' | 'format'
  >
> &
  Pick<EditPluginOptions, 'loadSource' | 'onEdit' | 'languages' | 'format'>;

export interface RegistryEntry {
  id: number;
  key: string;
  ns: string;
  lng: string;
  usedLng: string | undefined;
  params: Record<string, unknown>;
  missing: boolean;
  /** Raw default text passed to `t()`. */
  defaultValue?: string;
  /** The instance that translated the text. */
  i18n?: i18n;
}

export interface Registry {
  /** 0 for the first i18next instance on the page, 1 for the second, and so on. */
  instanceNumber(i18n: i18n): number;
  register(e: Omit<RegistryEntry, 'id'>): number;
  get(id: number): RegistryEntry | undefined;
  readonly size: number;
  /** Set by the running editor, so that further i18next instances join it. */
  addInstance?: (i18n: i18n, options: EditPluginOptions) => void;
}

export type StartEditor = (i18n: i18n, registry: Registry, options: EditPluginOptions) => void;
