import { wrap as m } from '../src/core/markers';
import { createScanner, type Binding, type Scanner } from '../src/editor/scanner';
import { createInteraction } from '../src/editor/ui/interaction';
import { createShadowRoot } from '../src/editor/ui/root';
import type { Toolbar } from '../src/editor/ui/toolbar';

let scanner: Scanner;
let root: ShadowRoot;
let host: HTMLElement;
let toolbar: Toolbar & { on: boolean };
let opened: Binding[][];
let destroy: () => void;

function fakeToolbar(): Toolbar & { on: boolean } {
  const listeners = new Set<(on: boolean) => void>();
  const t = {
    on: false,
    get editMode() {
      return t.on;
    },
    setEditMode(on: boolean) {
      t.on = on;
      listeners.forEach((fn) => fn(on));
    },
    onEditModeChange(fn: (on: boolean) => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    destroy() {},
  };
  return t;
}

beforeEach(() => {
  document.body.innerHTML = `
    <p id="p">${m(1, 'Hallo')}</p>
    <a id="a" href="#x"><svg id="icon"></svg><span id="label">${m(2, 'Go')}</span></a>
    <button id="plain">plain</button>
    <input id="i" placeholder="${m(3, 'Suche')}">
    <section title="${m(4, 'Bereich')}">
      <button title="${m(5, 'Tipp')}"><i></i><span id="nested">${m(6, 'Text')}</span> 3</button>
      <p id="other">${m(7, 'Absatz')}</p>
    </section>
    <div title="${m(8, 'Hinweis')}"><span id="only">${m(9, 'Info')}</span></div>
    <div title="${m(10, 'Bild')}"><img id="image" title="${m(11, 'Logo')}"></div>
    <p id="mixed">${m(20, 'Text')} <button id="unbound">+</button><input id="check" type="checkbox"></p>
    <a id="card" href="#c"><span>${m(21, 'Karte')}</span><button id="inner">x</button></a>
    <p id="sentence">${m(22, 'Bitte <a id="link" href="#l">AGB</a> lesen')} <a id="more" href="#m">mehr</a></p>
    <div title="${m(12, 'Formular')}"><input id="first" title="${m(13, 'Eins')}"><input></div>`;
  ({ root, host } = createShadowRoot(document));
  scanner = createScanner(document, ['placeholder', 'title'], (n) => host.contains(n));
  toolbar = fakeToolbar();
  opened = [];
  ({ destroy } = createInteraction({
    doc: document,
    root,
    scanner,
    toolbar,
    openDialog: (b) => opened.push(b),
  }));
});
afterEach(() => {
  destroy();
  scanner.disconnect();
  host.remove();
});

const $ = (sel: string) => document.querySelector(sel) as HTMLElement;
const fire = (el: Element, type: string) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, composed: true });
  el.dispatchEvent(e);
  return e;
};
const outline = () => root.querySelector<HTMLElement>('[data-part="outline"]');

test('collapsed: clicks pass through, no outline, dblclick does nothing', () => {
  expect(fire($('#label'), 'click').defaultPrevented).toBe(false);
  fire($('#p'), 'pointerover');
  expect(outline()?.hidden ?? true).toBe(true);
  fire($('#p'), 'dblclick');
  expect(opened).toEqual([]);
});

test('edit mode: click on bound element or interactive ancestor containing a binding is prevented', () => {
  toolbar.setEditMode(true);
  const pageListener = vi.fn();
  document.body.addEventListener('click', pageListener);
  expect(fire($('#label'), 'click').defaultPrevented).toBe(true);
  expect(fire($('#icon'), 'click').defaultPrevented).toBe(true);
  expect(fire($('#p'), 'click').defaultPrevented).toBe(true);
  expect(pageListener).not.toHaveBeenCalled();
  document.body.removeEventListener('click', pageListener);
});

test('edit mode: click on unbound element passes through', () => {
  toolbar.setEditMode(true);
  expect(fire($('#plain'), 'click').defaultPrevented).toBe(false);
});

test('edit mode: dblclick opens dialog with bindings of closest bound element', () => {
  toolbar.setEditMode(true);
  fire($('#label'), 'dblclick');
  expect(opened).toHaveLength(1);
  expect(opened[0]!.map((b) => b.id)).toEqual([2]);
  fire($('#i'), 'dblclick');
  expect(opened[1]).toMatchObject([{ id: 3, kind: 'attribute', attribute: 'placeholder' }]);
  fire($('#plain'), 'dblclick');
  expect(opened).toHaveLength(2);
});

test('edit mode: hover draws outline box inside shadow root, not on host element', () => {
  toolbar.setEditMode(true);
  const before = $('#p').getAttribute('style');
  fire($('#p'), 'pointerover');
  expect(outline()!.hidden).toBe(false);
  expect($('#p').getAttribute('style')).toBe(before);
  fire($('#plain'), 'pointerover');
  expect(outline()!.hidden).toBe(true);
});

test('leaving edit mode hides the outline', () => {
  toolbar.setEditMode(true);
  fire($('#p'), 'pointerover');
  toolbar.setEditMode(false);
  expect(outline()!.hidden).toBe(true);
});

test('events inside the shadow root are never intercepted', () => {
  toolbar.setEditMode(true);
  const btn = document.createElement('button');
  btn.textContent = 'x';
  root.append(btn);
  expect(fire(btn, 'click').defaultPrevented).toBe(false);
});

test('edit mode: hovering the editor UI hides the outline', () => {
  toolbar.setEditMode(true);
  fire($('#p'), 'pointerover');
  expect(outline()!.hidden).toBe(false);
  const ui = document.createElement('div');
  root.append(ui);
  fire(ui, 'pointerover');
  expect(outline()!.hidden).toBe(true);
});

test('the outline is placed before the editor UI, so the UI is painted over it', () => {
  destroy();
  const ui = document.createElement('div');
  ui.dataset.part = 'toolbar';
  root.append(ui);
  ({ destroy } = createInteraction({ doc: document, root, scanner, toolbar, openDialog() {} }));
  const children = [...root.children];
  expect(children.indexOf(outline()!)).toBeLessThan(children.indexOf(ui));
  expect(children[0]!.tagName).toBe('STYLE');
});

describe('double-click also offers the tooltip around the text', () => {
  const idsFor = (sel: string) => {
    toolbar.setEditMode(true);
    fire($(sel), 'dblclick');
    return opened[0]!.map((binding) => binding.id);
  };

  test('of the button it is in, but not of the section around that', () => {
    expect(idsFor('#nested')).toEqual([6, 5]);
  });
  test('of a wrapper that contains nothing else', () => {
    expect(idsFor('#only')).toEqual([9, 8]);
    opened = [];
    expect(idsFor('#image')).toEqual([11, 10]);
  });
  test('not of a container with other content', () => {
    expect(idsFor('#other')).toEqual([7]);
    opened = [];
    expect(idsFor('#first')).toEqual([13]);
  });
});

describe('controls without a translation of their own', () => {
  beforeEach(() => toolbar.setEditMode(true));

  test.each(['#unbound', '#check'])('%s works although the text around it is editable', (sel) => {
    expect(fire($(sel), 'click').defaultPrevented).toBe(false);
    fire($(sel), 'pointerover');
    expect(outline()!.hidden).toBe(true);
    fire($(sel), 'dblclick');
    expect(opened).toEqual([]);
  });
  test('the text around them is still blocked and editable', () => {
    expect(fire($('#mixed'), 'click').defaultPrevented).toBe(true);
    fire($('#mixed'), 'dblclick');
    expect(opened[0]!.map((b) => b.id)).toEqual([20]);
  });
  test('a control inside a translated link stays blocked, as it would follow the link', () => {
    expect(fire($('#inner'), 'click').defaultPrevented).toBe(true);
  });
});

describe('a link that is part of a translated sentence', () => {
  beforeEach(() => toolbar.setEditMode(true));

  test('is blocked, outlined and opens the sentence', () => {
    expect(fire($('#link'), 'click').defaultPrevented).toBe(true);
    fire($('#link'), 'pointerover');
    expect(outline()!.hidden).toBe(false);
    fire($('#link'), 'dblclick');
    expect(opened[0]!.map((b) => b.id)).toEqual([22]);
  });
  test('a link after the sentence still works', () => {
    expect(fire($('#more'), 'click').defaultPrevented).toBe(false);
  });
});
