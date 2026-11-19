import type { EditPluginOptions } from '../types';
import { attempt, getStorage } from './storage';

export const ENABLED_FLAG = 'i18next-edit:enabled';

interface Environment {
  search: string;
  session: Storage | undefined;
}

function browserEnvironment(): Environment {
  return { search: globalThis.location?.search ?? '', session: getStorage('session') };
}

/**
 * Decides whether the editor is on. An explicit option wins; otherwise the URL
 * parameter switches it on or off and the choice is remembered for the tab.
 */
export function isEnabled(
  enabledOption: EditPluginOptions['enabled'],
  queryParam: string,
  environment: Environment = browserEnvironment(),
): boolean {
  if (typeof enabledOption === 'boolean') return enabledOption;
  if (typeof enabledOption === 'function') return enabledOption();

  const { session } = environment;
  const params = new URLSearchParams(environment.search);
  if (params.has(queryParam)) {
    const value = params.get(queryParam);
    const enabled = value !== '0' && value !== 'false';
    attempt(() =>
      enabled ? session?.setItem(ENABLED_FLAG, '1') : session?.removeItem(ENABLED_FLAG),
    );
    return enabled;
  }
  return attempt(() => session?.getItem(ENABLED_FLAG)) === '1';
}
