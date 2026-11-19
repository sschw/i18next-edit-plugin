import { attempt } from '../../core/storage';

/**
 * Where the panel sits, measured from the viewport edges nearest to it. Anchoring
 * to the nearest edges keeps a corner panel in its corner when the window is
 * resized, and lets the Export menu open towards the middle of the screen.
 */
export interface PanelPosition {
  horizontal: 'left' | 'right';
  x: number;
  vertical: 'top' | 'bottom';
  y: number;
}

export const DEFAULT_POSITION: PanelPosition = {
  horizontal: 'right',
  x: 16,
  vertical: 'bottom',
  y: 16,
};

export const HANDLE_SELECTOR = '[data-part="drag-handle"]';
const KEYBOARD_STEP = 10;
const KEYBOARD_STEP_LARGE = 50;

const ARROW_KEYS: Record<string, [dx: number, dy: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export interface Draggable {
  /** Re-applies the position, e.g. after the panel's content and size changed. */
  update(): void;
  readonly position: PanelPosition;
  destroy(): void;
}

function isPosition(value: unknown): value is PanelPosition {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    (candidate.horizontal === 'left' || candidate.horizontal === 'right') &&
    (candidate.vertical === 'top' || candidate.vertical === 'bottom') &&
    Number.isFinite(candidate.x) &&
    Number.isFinite(candidate.y)
  );
}

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), Math.max(max, 0));

/**
 * Lets the user move a fixed `panel` by dragging (or focusing and pressing the
 * arrow keys on) any element inside it that matches `[data-part="drag-handle"]`.
 * The position is saved to `storage` under `storageKey`. Double-clicking the
 * handle puts the panel back in its default place.
 */
export function makeDraggable(ctx: {
  panel: HTMLElement;
  storage: Storage | undefined;
  storageKey: string;
}): Draggable {
  const { panel, storage, storageKey } = ctx;
  const view = panel.ownerDocument.defaultView ?? window;

  const loadPosition = (): PanelPosition => {
    const raw = attempt(() => storage?.getItem(storageKey));
    const parsed: unknown = raw ? attempt(() => JSON.parse(raw)) : undefined;
    return isPosition(parsed) ? parsed : { ...DEFAULT_POSITION };
  };
  const savePosition = () => {
    attempt(() => storage?.setItem(storageKey, JSON.stringify(position)));
  };

  let position = loadPosition();

  /** Converts a top-left corner in viewport pixels to a position anchored at the nearest edges. */
  const anchoredAt = (left: number, top: number): PanelPosition => {
    const { width, height } = panel.getBoundingClientRect();
    const right = view.innerWidth - left - width;
    const bottom = view.innerHeight - top - height;
    return {
      horizontal: left <= right ? 'left' : 'right',
      x: Math.min(left, right),
      vertical: top <= bottom ? 'top' : 'bottom',
      y: Math.min(top, bottom),
    };
  };

  /** Writes `position` to the panel's style, clamped so the panel stays fully on screen. */
  const applyPosition = () => {
    const { width, height } = panel.getBoundingClientRect();
    const x = clamp(position.x, view.innerWidth - width);
    const y = clamp(position.y, view.innerHeight - height);
    const style = panel.style;
    style.left = position.horizontal === 'left' ? `${x}px` : 'auto';
    style.right = position.horizontal === 'right' ? `${x}px` : 'auto';
    style.top = position.vertical === 'top' ? `${y}px` : 'auto';
    style.bottom = position.vertical === 'bottom' ? `${y}px` : 'auto';
    panel.dataset.horizontal = position.horizontal;
    panel.dataset.vertical = position.vertical;
  };

  const moveTo = (left: number, top: number) => {
    position = anchoredAt(left, top);
    applyPosition();
  };

  const isHandle = (target: EventTarget | null) =>
    target instanceof Element && target.closest(HANDLE_SELECTOR) !== null;

  // Pointer offset inside the panel while a drag is in progress.
  let grab: { offsetX: number; offsetY: number; pointerId: number } | null = null;

  const onPointerMove = (event: PointerEvent) => {
    if (!grab || event.pointerId !== grab.pointerId) return;
    event.preventDefault();
    moveTo(event.clientX - grab.offsetX, event.clientY - grab.offsetY);
  };

  const endDrag = (event: PointerEvent) => {
    if (!grab || event.pointerId !== grab.pointerId) return;
    grab = null;
    delete panel.dataset.dragging;
    view.removeEventListener('pointermove', onPointerMove);
    view.removeEventListener('pointerup', endDrag);
    view.removeEventListener('pointercancel', endDrag);
    savePosition();
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !isHandle(event.target)) return;
    event.preventDefault();
    const rect = panel.getBoundingClientRect();
    grab = {
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      pointerId: event.pointerId,
    };
    panel.dataset.dragging = '';
    // Keep receiving moves when the pointer leaves the window mid-drag.
    attempt(() => (event.target as Element).setPointerCapture?.(event.pointerId));
    view.addEventListener('pointermove', onPointerMove);
    view.addEventListener('pointerup', endDrag);
    view.addEventListener('pointercancel', endDrag);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const direction = ARROW_KEYS[event.key];
    if (!direction || !isHandle(event.target)) return;
    event.preventDefault();
    const step = event.shiftKey ? KEYBOARD_STEP_LARGE : KEYBOARD_STEP;
    const rect = panel.getBoundingClientRect();
    moveTo(rect.left + direction[0] * step, rect.top + direction[1] * step);
    savePosition();
  };

  const onDoubleClick = (event: MouseEvent) => {
    if (!isHandle(event.target)) return;
    position = { ...DEFAULT_POSITION };
    attempt(() => storage?.removeItem(storageKey));
    applyPosition();
  };

  panel.addEventListener('pointerdown', onPointerDown);
  panel.addEventListener('keydown', onKeyDown);
  panel.addEventListener('dblclick', onDoubleClick);
  view.addEventListener('resize', applyPosition);
  applyPosition();

  return {
    update: applyPosition,
    get position() {
      return { ...position };
    },
    destroy() {
      panel.removeEventListener('pointerdown', onPointerDown);
      panel.removeEventListener('keydown', onKeyDown);
      panel.removeEventListener('dblclick', onDoubleClick);
      view.removeEventListener('resize', applyPosition);
      view.removeEventListener('pointermove', onPointerMove);
      view.removeEventListener('pointerup', endDrag);
      view.removeEventListener('pointercancel', endDrag);
    },
  };
}
