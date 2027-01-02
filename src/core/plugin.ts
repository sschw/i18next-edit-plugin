import type { i18n, PostProcessorModule, ThirdPartyModule } from 'i18next';
import type { EditPluginOptions, Registry, StartEditor } from '../types';
import { isEnabled } from './enabled';
import { editLanguage } from './language';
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
  defaultValue?: unknown;
  i18nResolved?: ResolvedLookup;
}

interface Internals {
  loadEditor?: () => Promise<{ startEditor: StartEditor }>;
  registry?: Registry;
}

/**
 * The registry shared by all i18next instances on the page, even when each comes with its own
 * copy of this module: one scanner reads the markers of all of them, so ids must be unique.
 */
function pageRegistry(): Registry {
  const page = globalThis as { [key: symbol]: Registry | undefined };
  return (page[Symbol.for('i18next-edit-plugin:registry')] ??= createRegistry());
}

const firstOf = <T>(value: T | readonly T[] | undefined): T | undefined =>
  Array.isArray(value) ? (value as readonly T[])[0] : (value as T | undefined);

/** Post-processor that records each translation in the registry and wraps it in markers. */
function createMarkingPostProcessor(
  instance: i18n,
  registry: Registry,
  languages: string[] | undefined,
  isMarking: () => boolean,
): PostProcessorModule {
  const defaultNamespace = () =>
    String(firstOf(instance.options.defaultNS as string | string[]) ?? 'translation');

  return {
    type: 'postProcessor',
    // i18next 23 keeps the post-processors of all instances in one list, by name.
    name: POST_PROCESSOR + (registry.instanceNumber(instance) || ''),
    process(value, key, options) {
      if (typeof value !== 'string' || !isMarking()) return value;
      const translateOptions = options as TranslateOptions;
      const lookup = translateOptions.i18nResolved;
      const usedKey = lookup?.exactUsedKey ?? lookup?.usedKey ?? String(firstOf(key));
      const { defaultValue } = translateOptions;
      // i18next passes no `lng` for missing keys. `resolvedLanguage` would be the fallback
      // language while the chosen one has no translations yet.
      const lng = translateOptions.lng ?? instance.language ?? instance.resolvedLanguage;
      const id = registry.register({
        i18n: instance,
        key: usedKey,
        ns: lookup?.usedNS ?? firstOf(translateOptions.ns) ?? defaultNamespace(),
        lng: editLanguage(instance, lng, languages),
        usedLng: lookup?.usedLng,
        params: lookup?.usedParams ?? {},
        missing: lookup ? lookup.res === undefined : false,
        defaultValue:
          typeof defaultValue === 'string' && defaultValue !== usedKey ? defaultValue : undefined,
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
    postProcessor.name,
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
  const loadEditor = internals.loadEditor ?? (() => import('../editor/index'));

  return {
    type: '3rdParty',
    init(instance: i18n) {
      if (typeof document === 'undefined') return;
      if (!isEnabled(options.enabled, options.queryParam ?? 'i18n-edit')) return;

      const registry = internals.registry ?? pageRegistry();
      let marking = !options.startWhen;
      enablePostProcessor(
        instance,
        createMarkingPostProcessor(instance, registry, options.languages, () => marking),
      );

      whenDomReady(() => {
        // `startWhen` is the app's code: if it throws, only the editor may fail, not `init()`.
        Promise.all([loadEditor(), (async () => options.startWhen?.())()])
          .then(([editor]) => {
            editor.startEditor(instance, registry, options);
            if (marking) return;
            marking = true;
            // Everything on the page was rendered without markers.
            if (instance.isInitialized) instance.emit('languageChanged', instance.language);
          })
          .catch((error: unknown) =>
            console.error('[i18next-edit-plugin] editor failed to load', error),
          );
      });
    },
  };
}
