import { DEFAULT_POSITION, makeDraggable, type Draggable } from '../src/editor/ui/drag';
import { fakeStorage, throwingStorage } from './helpers/storage';

const WIDTH = 200;
const HEIGHT = 40;
const KEY = 'k:position';

let panel: HTMLElement;
let handle: HTMLElement;
let draggable: Draggable;

/** happy-dom has no layout: derive the panel's rect from the inline position it was given. */
function fakeLayout(element: HTMLElement) {
  element.getBoundingClientRect = () => {
    const px = (value: string) => Number.parseFloat(value);
    const left =
      element.style.left && element.style.left !== 'auto'
        ? px(element.style.left)
        : innerWidth - px(element.style.right) - WIDTH;
    const top =
      element.style.top && element.style.top !== 'auto'
        ? px(element.style.top)
        : innerHeight - px(element.style.bottom) - HEIGHT;
    return DOMRect.fromRect({ x: left, y: top, width: WIDTH, height: HEIGHT });
  };
}

function setup(storage: Storage = fakeStorage()) {
  panel = document.createElement('div');
  handle = document.createElement('button');
  handle.dataset.part = 'drag-handle';
  panel.append(handle, document.createElement('span'));
  document.body.append(panel);
  fakeLayout(panel);
  draggable = makeDraggable({ panel, storage, storageKey: KEY });
  return storage;
}

const pointer = (target: EventTarget, type: string, clientX: number, clientY: number) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      clientX,
      clientY,
      button: 0,
      pointerId: 1,
    }),
  );

function drag(fromX: number, fromY: number, toX: number, toY: number) {
  pointer(handle, 'pointerdown', fromX, fromY);
  pointer(window, 'pointermove', toX, toY);
  pointer(window, 'pointerup', toX, toY);
}

const rect = () => panel.getBoundingClientRect();
const key = (code: string, shiftKey = false) =>
  handle.dispatchEvent(new KeyboardEvent('keydown', { key: code, shiftKey, bubbles: true }));

afterEach(() => {
  draggable?.destroy();
  panel?.remove();
});

test('starts bottom-right by default', () => {
  setup();
  expect(draggable.position).toEqual(DEFAULT_POSITION);
  expect(panel.style.right).toBe('16px');
  expect(panel.style.bottom).toBe('16px');
  expect(panel.dataset.horizontal).toBe('right');
  expect(panel.dataset.vertical).toBe('bottom');
});

test('dragging the handle moves the panel, anchored to the nearest edges, and saves it', () => {
  const storage = setup();
  const start = rect();
  // Grab 10px into the panel, drop it near the top-left corner.
  drag(start.left + 10, start.top + 10, 50, 30);
  expect(rect().left).toBe(40);
  expect(rect().top).toBe(20);
  expect(draggable.position).toEqual({ horizontal: 'left', x: 40, vertical: 'top', y: 20 });
  expect(panel.dataset.horizontal).toBe('left');
  expect(panel.dataset.vertical).toBe('top');
  expect(JSON.parse(storage.getItem(KEY)!)).toEqual(draggable.position);
});

test('only the handle starts a drag', () => {
  setup();
  const before = rect();
  const other = panel.querySelector('span')!;
  pointer(other, 'pointerdown', before.left + 50, before.top + 5);
  pointer(window, 'pointermove', 10, 10);
  pointer(window, 'pointerup', 10, 10);
  expect(rect()).toEqual(before);
});

test('a moved panel is restored from storage', () => {
  const storage = fakeStorage({
    [KEY]: JSON.stringify({ horizontal: 'left', x: 100, vertical: 'top', y: 50 }),
  });
  setup(storage);
  expect(panel.style.left).toBe('100px');
  expect(panel.style.top).toBe('50px');
  expect(panel.style.right).toBe('auto');
});

test('invalid stored positions fall back to the default', () => {
  setup(fakeStorage({ [KEY]: '{"horizontal":"middle"}' }));
  expect(draggable.position).toEqual(DEFAULT_POSITION);
  draggable.destroy();
  panel.remove();
  setup(fakeStorage({ [KEY]: 'not json' }));
  expect(draggable.position).toEqual(DEFAULT_POSITION);
});

test('stays fully on screen when dragged or restored outside the viewport', () => {
  setup();
  drag(rect().left + 10, rect().top + 10, -500, -500);
  expect(rect().left).toBe(0);
  expect(rect().top).toBe(0);

  draggable.destroy();
  panel.remove();
  setup(fakeStorage({ [KEY]: JSON.stringify({ ...DEFAULT_POSITION, x: 5000, y: 5000 }) }));
  expect(rect().left).toBe(0);
  expect(rect().top).toBe(0);
});

test('arrow keys on the handle move the panel (Shift for bigger steps)', () => {
  const storage = setup();
  const start = rect();
  key('ArrowLeft');
  expect(rect().left).toBe(start.left - 10);
  key('ArrowUp', true);
  expect(rect().top).toBe(start.top - 50);
  expect(storage.setItem).toHaveBeenCalledWith(KEY, expect.any(String));
});

test('double-clicking the handle resets the position', () => {
  const storage = setup();
  drag(rect().left + 10, rect().top + 10, 50, 30);
  handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  expect(draggable.position).toEqual(DEFAULT_POSITION);
  expect(panel.style.right).toBe('16px');
  expect(storage.getItem(KEY)).toBeNull();
});

test('re-clamps on window resize', () => {
  setup(
    fakeStorage({ [KEY]: JSON.stringify({ horizontal: 'left', x: 800, vertical: 'top', y: 0 }) }),
  );
  expect(rect().left).toBe(800);
  const width = innerWidth;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 600 });
  try {
    window.dispatchEvent(new Event('resize'));
    expect(rect().left).toBe(600 - WIDTH);
  } finally {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  }
});

test('works when storage throws', () => {
  setup(throwingStorage());
  expect(() => drag(rect().left + 10, rect().top + 10, 50, 30)).not.toThrow();
  expect(rect().left).toBe(40);
});

test('destroy stops listening', () => {
  setup();
  draggable.destroy();
  const before = rect();
  drag(before.left + 10, before.top + 10, 50, 30);
  expect(rect()).toEqual(before);
});
