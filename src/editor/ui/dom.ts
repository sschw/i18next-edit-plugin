export interface ElementProps {
  /** Stable hook for tests and styling, written to `data-part`. */
  part?: string;
  text?: string;
  className?: string;
}

/** Creates an element; falsy children are skipped so optional parts can be passed inline. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElementProps = {},
  ...children: (Node | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (props.part) element.dataset.part = props.part;
  if (props.text !== undefined) element.textContent = props.text;
  if (props.className) element.className = props.className;
  for (const child of children) if (child) element.append(child);
  return element;
}

/** A `type="button"` button, so it never submits a surrounding form. */
export function button(
  text: string,
  part: string,
  options: { className?: string; onClick?: () => void } = {},
  ...children: (Node | null | undefined | false)[]
): HTMLButtonElement {
  const result = el('button', { text, part, className: options.className }, ...children);
  result.type = 'button';
  if (options.onClick) result.addEventListener('click', options.onClick);
  return result;
}
