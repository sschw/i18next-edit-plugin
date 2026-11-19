import type { i18n } from 'i18next';
import type { ResolvedOptions } from '../types';
import { parseTree, type ParseError } from 'jsonc-parser';
import { detectFormat, fromObject } from './json/document';
import { fillTemplate } from './template';

export interface SourceFile {
  text: string;
  origin: 'loadSource' | 'backend' | 'memory' | 'missing';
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

function backendLoadPath(instance: i18n): LoadPath | undefined {
  const connector = instance.services?.backendConnector as unknown as
    { backend?: { options?: { loadPath?: LoadPath } } } | undefined;
  return connector?.backend?.options?.loadPath;
}

async function fromBackend(
  instance: i18n,
  lng: string,
  ns: string,
  options: ResolvedOptions,
  fetchImpl: typeof fetch,
): Promise<SourceFile | undefined> {
  const loadPath = backendLoadPath(instance);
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

/** Finds the original translation file for `(lng, ns)` so exports can be drop-in replacements. */
export async function resolveSource(
  instance: i18n,
  lng: string,
  ns: string,
  options: ResolvedOptions,
  fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<SourceFile> {
  const fromOption = await fromLoadSource(lng, ns, options);
  if (fromOption) return fromOption;
  const fromHttp = await fromBackend(instance, lng, ns, options, fetchImpl);
  if (fromHttp) return fromHttp;
  const bundle = instance.getResourceBundle(lng, ns) as object | undefined;
  if (bundle && typeof bundle === 'object') {
    return {
      text: fromObject(structuredClone(bundle), generatedFormat(options)),
      origin: 'memory',
      approximate: true,
    };
  }
  return emptyFile(options);
}
