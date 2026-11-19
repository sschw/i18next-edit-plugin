import { createI18n } from '../shared/i18n';

const i18n = await createI18n();
const app = document.getElementById('app')!;
let count = 2;

function h(tag: string, attrs: Record<string, string> = {}, ...children: (Node | string)[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

function render() {
  const t = i18n.t;
  document.title = t('title');
  const add = h('button', { id: 'add', type: 'button' }, '+');
  add.addEventListener('click', () => {
    count++;
    render();
  });
  app.replaceChildren(
    h('h1', { id: 'title' }, t('title')),
    h(
      'nav',
      {},
      h('a', { id: 'home', href: '#home' }, t('nav.home')),
      ' ',
      h(
        'a',
        { id: 'about', href: '#about' },
        h('span', { id: 'about-icon' }, '→'),
        ' ',
        h('span', {}, t('nav.about')),
      ),
    ),
    h('p', { id: 'greeting' }, t('greeting', { name: 'Ana' })),
    h('p', { id: 'intro' }, t('intro')),
    h('input', { id: 'search', placeholder: t('search.placeholder') }),
    h('p', { id: 'only' }, t('onlyEnglish')),
    h(
      'p',
      {},
      h('span', { id: 'cart' }, t('cart:items', { count })),
      ' ',
      add,
      ' ',
      h(
        'button',
        { id: 'checkout', type: 'button', title: t('cart:checkoutHint') },
        t('cart:checkout'),
      ),
    ),
    h('p', { id: 'notfound' }, t('404')),
    h('footer', { id: 'footer' }, t('footer')),
  );
}

i18n.on('languageChanged', render);
render();
