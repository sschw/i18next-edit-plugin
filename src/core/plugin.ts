import type { i18n, PostProcessorModule, ThirdPartyModule } from 'i18next';
import type { EditPluginOptions, Registry, ResolvedOptions, StartEditor } from '../types';
import { isEnabled } from './enabled';
import { wrap } from './markers';
import { createRegistry } from './registry';

export const POST_PROCESSOR = 'i18nextEdit';

/** What i18next passes as `i18nResolved` when `postProcessPassResolved` is on. */
interface ResolvedLookup {
  res?: unknown;
  usedKey?: string;
  exactUsedKey?: string;
  usedLng?: string;
  usedNS?: string;
  usedParams?: Record<string, unknown>;
}

interface TranslateOptions {
  lng?: string;
  ns?: string | string[];
  i18nResolved?: ResolvedLookup;
}

interface Internals {
  loadEditor?: () => Promise<{ startEditor: StartEditor }>;
  registry?: Registry;
}

const firstOf = <T>(value: T | readonly T[] | undefined): T | undefined =>
  Array.isArray(value) ? (value as readonly T[])[0] : (value as T | undefined);

function resolveOptions(options: EditPluginOptions): ResolvedOptions {
  return {
    queryParam: options.queryParam ?? 'i18n-edit',
    filePath: options.filePath ?? '{{lng}}/{{ns}}.json',
    fileName: options.fileName ?? '{{lng}}-{{ns}}.json',
    sortKeys: options.sortKeys ?? false,
    storageKey: options.storageKey ?? 'i18next-edit',
    attributes: options.attributes ?? ['title', 'placeholder', 'alt', 'aria-label', 'value'],
    loadSource: options.loadSource,
    onEdit: options.onEdit,
    languages: options.languages,
    format: options.format,
  };
}

/** Post-processor that records each translation in the registry and wraps it in markers. */
function createMarkingPostProcessor(instance: i18n, registry: Registry): PostProcessorModule {
  const defaultNamespace = () =>
    String(firstOf(instance.options.defaultNS as string | string[]) ?? 'translation');

  return {
    type: 'postProcessor',
    name: POST_PROCESSOR,
    process(value, key, options) {
      if (typeof value !== 'string') return value;
      const translateOptions = options as TranslateOptions;
      const lookup = translateOptions.i18nResolved;
      const id = registry.register({
        key: lookup?.exactUsedKey ?? lookup?.usedKey ?? String(firstOf(key)),
        ns: lookup?.usedNS ?? firstOf(translateOptions.ns) ?? defaultNamespace(),
        lng: translateOptions.lng ?? instance.resolvedLanguage ?? instance.language,
        usedLng: lookup?.usedLng,
        params: lookup?.usedParams ?? {},
        missing: lookup ? lookup.res === undefined : false,
      });
      return wrap(id, value);
    },
  };
}

function enablePostProcessor(instance: i18n, postProcessor: PostProcessorModule): void {
  instance.use(postProcessor);
  const existingPostProcessors = instance.options.postProcess;
  instance.options.postProcess = [
    ...(existingPostProcessors === false || existingPostProcessors === undefined
      ? []
      : ([] as string[]).concat(existingPostProcessors)),
    POST_PROCESSOR,
  ];
  instance.options.postProcessPassResolved = true;
}

function whenDomReady(callback: () => void): void {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', callback, { once: true });
  } else {
    callback();
  }
}

/**
 * i18next plugin: `i18next.use(EditPlugin())`. When enabled it marks every
 * translated string and lazily loads the in-page editor.
 */
export function EditPlugin(
  options: EditPluginOptions = {},
  internals: Internals = {},
): ThirdPartyModule {
  const resolvedOptions = resolveOptions(options);
  const loadEditor = internals.loadEditor ?? (() => import('../editor/index'));

  return {
    type: '3rdParty',
    init(instance: i18n) {
      if (typeof document === 'undefined') return;
      if (!isEnabled(options.enabled, resolvedOptions.queryParam)) return;

      const registry = internals.registry ?? createRegistry();
      enablePostProcessor(instance, createMarkingPostProcessor(instance, registry));

      whenDomReady(() => {
        loadEditor()
          .then((editor) => editor.startEditor(instance, registry, resolvedOptions))
          .catch((error: unknown) =>
            console.error('[i18next-edit-plugin] editor failed to load', error),
          );
      });
    },
  };
}
