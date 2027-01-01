import type { Binding, Scanner } from '../scanner';
import type { Toolbar } from './toolbar';

/** Elements that react to clicks (navigate, submit, toggle, take input). */
const INTERACTIVE =
  'a,button,label,summary,select,input,textarea,[role=button],[role=link],[role=checkbox],[role=switch],[role=tab],[role=menuitem],[role=option]';

/** Space between a translated element and its hover outline, in pixels. */
const OUTLINE_GAP = 2;

/**
 * The translations offered for `element`: its own, then those in attributes (e.g. a tooltip)
 * of the elements around it, up to the link or button it belongs to. Outside of links and
 * buttons, only wrappers that contain nothing but `element` count.
 */
function editableBindings(scanner: Scanner, element: Element): Binding[] {
  const bindings = scanner.bindingsFor(element);
  const interactive = element.closest(INTERACTIVE);
  const text = element.textContent.trim();
  const isWrapper = (outer: Element) =>
    text === ''
      ? outer.childElementCount === 1 && outer.textContent.trim() === ''
      : outer.textContent.trim() === text;

  for (let outer = element.parentElement; outer; outer = outer.parentElement) {
    if (!interactive?.contains(outer) && !isWrapper(outer)) break;
    bindings.push(...scanner.bindingsFor(outer).filter(({ kind }) => kind === 'attribute'));
  }
  return bindings;
}

/**
 * While edit mode is on: outlines translated elements on hover, opens the
 * dialog on double-click and stops clicks from activating links and buttons
 * that contain translations.
 */
export function createInteraction(ctx: {
  doc: Document;
  root: ShadowRoot;
  scanner: Scanner;
  toolbar: Toolbar;
  openDialog(bindings: Binding[]): void;
}): { destroy(): void } {
  const { doc, root, scanner, toolbar } = ctx;
  const host = root.host;

  // Placed first in the shadow root, so the editor UI is painted over it (see `.outline` CSS too).
  const outline = doc.createElement('div');
  outline.dataset.part = 'outline';
  outline.className = 'outline';
  outline.hidden = true;
  const firstUi = [...root.children].find((child) => child.tagName !== 'STYLE');
  root.insertBefore(outline, firstUi ?? null);
  let outlinedElement: Element | null = null;

  const isFromEditorUi = (event: Event) => event.composedPath().includes(host);
  const isEditingPageEvent = (event: Event) => toolbar.editMode && !isFromEditorUi(event);
  const targetOf = (event: Event): Element | null => {
    const target = event.composedPath()[0] ?? event.target;
    if (target instanceof Element) return target;
    return target instanceof Node ? target.parentElement : null;
  };

  /**
   * Whether edit mode takes over at `target`. A link or button (or one around it) counts when it
   * contains a translation or is part of one. Others keep working, even next to translated text.
   */
  const isEditable = (target: Element): boolean => {
    let interactive = target.closest(INTERACTIVE);
    if (!interactive) return scanner.closestBound(target) !== null;
    for (; interactive; interactive = interactive.parentElement?.closest(INTERACTIVE) ?? null) {
      if (scanner.hasBindingWithin(interactive) || scanner.isInsideTranslation(interactive)) {
        return true;
      }
    }
    return false;
  };
  const editableElementAt = (target: Element | null) =>
    target && isEditable(target) ? scanner.closestBound(target) : null;

  const block = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  function hideOutline() {
    outlinedElement = null;
    outline.hidden = true;
  }

  const positionOutline = () => {
    if (!outlinedElement?.isConnected) return hideOutline();
    const rect = outlinedElement.getBoundingClientRect();
    outline.style.top = `${rect.top - OUTLINE_GAP}px`;
    outline.style.left = `${rect.left - OUTLINE_GAP}px`;
    outline.style.width = `${rect.width + 2 * OUTLINE_GAP}px`;
    outline.style.height = `${rect.height + 2 * OUTLINE_GAP}px`;
    outline.hidden = false;
  };

  const onClick = (event: Event) => {
    if (!isEditingPageEvent(event)) return;
    const target = targetOf(event);
    if (target && isEditable(target)) block(event);
  };

  const onSubmit = (event: Event) => {
    if (!isEditingPageEvent(event)) return;
    const submitter = (event as SubmitEvent).submitter;
    if (submitter && isEditable(submitter)) block(event);
  };

  const onDoubleClick = (event: Event) => {
    if (!isEditingPageEvent(event)) return;
    const boundElement = editableElementAt(targetOf(event));
    if (!boundElement) return;
    block(event);
    doc.getSelection?.()?.removeAllRanges();
    hideOutline();
    ctx.openDialog(editableBindings(scanner, boundElement));
  };

  const onPointerOver = (event: Event) => {
    if (!toolbar.editMode) return;
    // Over the toolbar (or while dragging it) the outline would only get in the way.
    if (isFromEditorUi(event)) return hideOutline();
    const boundElement = editableElementAt(targetOf(event));
    if (!boundElement) return hideOutline();
    outlinedElement = boundElement;
    positionOutline();
  };

  const onViewportChange = () => {
    if (outlinedElement) positionOutline();
  };

  const unsubscribeMode = toolbar.onEditModeChange((on) => {
    if (!on) hideOutline();
  });

  const capture = { capture: true } as const;
  const view = doc.defaultView;
  doc.addEventListener('click', onClick, capture);
  doc.addEventListener('auxclick', onClick, capture);
  doc.addEventListener('submit', onSubmit, capture);
  doc.addEventListener('dblclick', onDoubleClick, capture);
  doc.addEventListener('pointerover', onPointerOver, capture);
  view?.addEventListener('scroll', onViewportChange, true);
  view?.addEventListener('resize', onViewportChange);

  return {
    destroy() {
      doc.removeEventListener('click', onClick, capture);
      doc.removeEventListener('auxclick', onClick, capture);
      doc.removeEventListener('submit', onSubmit, capture);
      doc.removeEventListener('dblclick', onDoubleClick, capture);
      doc.removeEventListener('pointerover', onPointerOver, capture);
      view?.removeEventListener('scroll', onViewportChange, true);
      view?.removeEventListener('resize', onViewportChange);
      unsubscribeMode();
      outline.remove();
    },
  };
}
