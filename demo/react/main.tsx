import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider, Trans, initReactI18next, useTranslation } from 'react-i18next';
import { createI18n } from '../shared/i18n';

function App() {
  const { t } = useTranslation(['common', 'cart']);
  const [count, setCount] = useState(2);
  useEffect(() => {
    document.title = t('title');
  });
  return (
    <main>
      <h1 id="title">{t('title')}</h1>
      <nav>
        <a id="home" href="#home">
          {t('nav.home')}
        </a>{' '}
        <a id="about" href="#about">
          <svg id="about-icon" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <circle cx="6" cy="6" r="5" fill="currentColor" />
          </svg>{' '}
          <span>{t('nav.about')}</span>
        </a>
      </nav>
      <p id="greeting">{t('greeting', { name: 'Ana' })}</p>
      <p id="intro">{t('intro')}</p>
      <p id="rich">
        <Trans i18nKey="rich" components={{ 1: <strong /> }} />
      </p>
      <input id="search" placeholder={t('search.placeholder')} />
      <p id="only">{t('onlyEnglish')}</p>
      <p>
        <span id="cart">{t('cart:items', { count })}</span>{' '}
        <button id="add" type="button" onClick={() => setCount((c) => c + 1)}>
          +
        </button>{' '}
        <button id="checkout" type="button" title={t('cart:checkoutHint')}>
          {t('cart:checkout')}
        </button>
      </p>
      <p id="notfound">{t('404')}</p>
      <footer id="footer">{t('footer')}</footer>
    </main>
  );
}

const i18n = await createI18n(initReactI18next);
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <App />
    </I18nextProvider>
  </StrictMode>,
);
