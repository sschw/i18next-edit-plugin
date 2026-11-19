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
    <input id="i" placeholder="${m(3, 'Suche')}">`;
  ({ root, host } = createShadowRoot(document));
  scanner = createScanner(document, ['placeholder'], (n) => host.contains(n));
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
