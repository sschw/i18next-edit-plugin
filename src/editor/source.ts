import type { i18n } from 'i18next';
import type { ResolvedOptions } from '../types';
import { parseTree, type ParseError } from 'jsonc-parser';
import { detectFormat, fromObject } from './json/document';
import { fillTemplate } from './template';

export interface SourceFile {
  text: string;
  /** `missing`: the file doesn't exist yet. `unavailable`: it may exist but couldn't be read. */
  origin: 'loadSource' | 'backend' | 'memory' | 'missing' | 'unavailable';
  approximate: boolean;
}

type LoadPath = string | ((lngs: string[], namespaces: string[]) => string | Promise<string>);

/** Only a well-formed JSON object can be a translation file (not e.g. an SPA's index.html). */
function isJsonObject(text: string): boolean {
  const errors: ParseError[] = [];
  // Be as lenient as the editing step (BOM, comments, trailing commas); an HTML page still fails.
  const root = parseTree(text.replace(/^\uFEFF/, ''), errors, { allowTrailingComma: true });
  return errors.length === 0 && root?.type === 'object';
}

function generatedFormat(options: ResolvedOptions) {
  return detectFormat('', options.format);
}

/** An empty file, for a `(lng, ns)` that doesn't exist yet. */
function emptyFile(options: ResolvedOptions): SourceFile {
  const format = generatedFormat(options);
  const text = '{}' + (format.finalNewline ? format.eol : '');
  return { text, origin: 'missing', approximate: false };
}

/** A module namespace object from `import('…?raw')` without `.then(m => m.default)`. */
function isDefaultOnlyModule(value: unknown): value is { default: unknown } {
  return (
    !!value && typeof value === 'object' && 'default' in value && Object.keys(value).length === 1
  );
}

async function fromLoadSource(
  lng: string,
  ns: string,
  options: ResolvedOptions,
): Promise<SourceFile | undefined> {
  if (!options.loadSource) return undefined;
  let loaded: unknown;
  try {
    loaded = await options.loadSource(lng, ns);
  } catch {
    return undefined;
  }
  if (isDefaultOnlyModule(loaded)) loaded = loaded.default;

  if (loaded === null) return emptyFile(options);
  if (typeof loaded === 'string') {
    return isJsonObject(loaded)
      ? { text: loaded, origin: 'loadSource', approximate: false }
      : undefined;
  }
  if (loaded && typeof loaded === 'object') {
    return {
      text: fromObject(loaded, generatedFormat(options)),
      origin: 'loadSource',
      approximate: true,
    };
  }
  return undefined;
}

interface BackendConnector {
  backend?: { options?: { loadPath?: LoadPath } };
  read(
    lng: string,
    ns: string,
    method: 'read',
    tried: number,
    wait: number,
    callback: (error: unknown, data: unknown) => void,
  ): void;
}

/** i18next's connector to the app's backend, if the app has one. */
function connectorOf(instance: i18n): BackendConnector | undefined {
  const connector = instance.services?.backendConnector as unknown as BackendConnector | undefined;
  return connector?.backend ? connector : undefined;
}

/**
 * Reads a namespace that this page doesn't use through the app's backend. Not with
 * `reloadResources`: after a failure, i18next would never load the namespace for the app.
 */
async function readThroughBackend(
  connector: BackendConnector,
  lng: string,
  ns: string,
): Promise<object | undefined> {
  const data = await new Promise<unknown>((resolve, reject) => {
    // All tries used up: report a failure now instead of retrying for several seconds.
    connector.read(lng, ns, 'read', Infinity, 0, (error, data) =>
      error ? reject(error as Error) : resolve(data),
    );
  }).catch(() => undefined);
  return data && typeof data === 'object' ? data : undefined;
}

async function fromBackend(
  instance: i18n,
  lng: string,
  ns: string,
  options: ResolvedOptions,
  fetchImpl: typeof fetch,
): Promise<SourceFile | undefined> {
  const loadPath = connectorOf(instance)?.backend?.options?.loadPath;
  if (!loadPath) return undefined;
  try {
    const template = typeof loadPath === 'function' ? await loadPath([lng], [ns]) : loadPath;
    const response = await fetchImpl(fillTemplate(template, lng, ns));
    if (response.status === 404) return emptyFile(options);
    if (!response.ok) return undefined;
    const text = await response.text();
    return isJsonObject(text) ? { text, origin: 'backend', approximate: false } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Finds the original translation file for `(lng, ns)` so exports can be drop-in replacements.
 * `hasOnlyEdits` tells whether the bundle in i18next holds nothing but edits, in which case it
 * is no substitute for the file.
 */
export async function resolveSource(
  instance: i18n,
  lng: string,
  ns: string,
  options: ResolvedOptions,
  fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args),
  hasOnlyEdits: (lng: string, ns: string) => boolean = () => false,
): Promise<SourceFile> {
  const fromOption = await fromLoadSource(lng, ns, options);
  if (fromOption) return fromOption;
  const fromHttp = await fromBackend(instance, lng, ns, options, fetchImpl);
  if (fromHttp) return fromHttp;

  const bundle = hasOnlyEdits(lng, ns)
    ? undefined
    : (instance.getResourceBundle(lng, ns) as object | undefined);
  if (bundle && typeof bundle === 'object') {
    return {
      text: fromObject(structuredClone(bundle), generatedFormat(options)),
      origin: 'memory',
      approximate: true,
    };
  }
  const connector = connectorOf(instance);
  const unloaded = connector && (await readThroughBackend(connector, lng, ns));
  if (unloaded) {
    return {
      text: fromObject(unloaded, generatedFormat(options)),
      origin: 'backend',
      approximate: true,
    };
  }
  const file = emptyFile(options);
  // Without a loader the app has everything in memory, so the file really doesn't exist.
  return options.loadSource || connector ? { ...file, origin: 'unavailable' } : file;
}
