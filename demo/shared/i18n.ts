import i18next, { type Module, type i18n } from 'i18next';
import resourcesToBackend from 'i18next-resources-to-backend';
import { EditPlugin } from '@sschw/i18next-edit-plugin';

/**
 * Same setup as the target app: translations are bundled and loaded with a
 * dynamic import. `loadSource` gives the editor the raw file text so exports
 * keep the exact key order and formatting.
 */
export async function createI18n(...plugins: Module[]): Promise<i18n> {
  const instance = i18next.createInstance();
  instance
    .use(resourcesToBackend((lng: string, ns: string) => import(`../locales/${lng}/${ns}.json`)))
    .use(
      EditPlugin({
        loadSource: (lng, ns) =>
          import(`../locales/${lng}/${ns}.json?raw`).then((m: { default: string }) => m.default),
      }),
    );
  for (const plugin of plugins) instance.use(plugin);
  await instance.init({
    lng: 'de',
    fallbackLng: 'en',
    supportedLngs: ['en', 'de'],
    ns: ['common', 'cart'],
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  });
  return instance;
}
