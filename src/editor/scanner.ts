import { hasMarkers, strip, tokenize } from './tokens';

export interface Binding {
  id: number;
  element: Element;
  kind: 'text' | 'attribute';
  attribute?: string;
  /** Set only when the translation is the whole content of exactly one text node. */
  textNode?: Text;
  /** Set when the translation spans several nodes: the text nodes it starts and ends in. */
  range?: { start: Text; end: Text };
}

export interface Scanner {
  bindingsFor(element: Element): Binding[];
  closestBound(target: Element): Element | null;
  hasBindingWithin(element: Element): boolean;
  /** Whether `element` is markup inside a translation, e.g. a link in a sentence. */
  isInsideTranslation(element: Element): boolean;
  allBindings(): Binding[];
  subscribe(listener: () => void): () => void;
  /** Scans further attributes, on the current page and from now on. */
  addAttributes(names: string[]): void;
  disconnect(): void;
}

const SKIP_PARENTS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

/** A START token waiting for its END, possibly in a later text node. */
interface OpenToken {
  id: number;
  node: Text;
  /** Nothing but markers precedes the START in its text node. */
  startsNode: boolean;
}

function commonAncestor(a: Node, b: Node): Element | null {
  const ancestorsOfA = new Set<Node>();
  for (let node: Node | null = a; node; node = node.parentNode) ancestorsOfA.add(node);
  for (let node: Node | null = b; node; node = node.parentNode) {
    if (ancestorsOfA.has(node)) return node instanceof Element ? node : node.parentElement;
  }
  return null;
}

function documentOrder(a: Node, b: Node): number {
  if (a === b) return 0;
  return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

const isTitleText = (node: Text) => node.parentElement?.tagName === 'TITLE';

/**
 * Strips a form field's current value. It is separate from the `value` attribute (and a
 * textarea's text) once a script such as React has set it.
 */
function stripFieldValue(element: Element | null): void {
  const isField = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
  if (!isField || !hasMarkers(element.value)) return;
  const stripped = strip(element.value);
  if (stripped !== element.value) element.value = stripped;
}

/**
 * Finds the marked translations on the page, remembers which element shows
 * which translation (a "binding") and strips the markers. A MutationObserver
 * keeps this up to date as the app renders.
 */
export function createScanner(
  root: Document,
  attributes: string[],
  ignore: (node: Node) => boolean,
): Scanner {
  const bindingsByElement = new WeakMap<Element, Binding[]>();
  /** Elements that currently have bindings (a WeakMap can't be iterated). */
  const tracked = new Set<Element>();
  /** Bindings produced from a text node, so re-rendering that node replaces them. */
  const bindingsByTextNode = new WeakMap<Text, Binding[]>();
  /** Values this scanner wrote itself after stripping, so their mutations are ignored. */
  const strippedText = new WeakMap<Text, string>();
  const strippedAttributes = new WeakMap<Element, Map<string, string>>();
  const listeners = new Set<() => void>();
  const scannedAttributes = new Set(attributes.map((name) => name.toLowerCase()));

  const addBinding = (binding: Binding, sourceNodes: Text[] = []) => {
    const list = bindingsByElement.get(binding.element) ?? [];
    list.push(binding);
    bindingsByElement.set(binding.element, list);
    tracked.add(binding.element);
    for (const textNode of sourceNodes) {
      const fromNode = bindingsByTextNode.get(textNode) ?? [];
      fromNode.push(binding);
      bindingsByTextNode.set(textNode, fromNode);
    }
  };

  const removeBinding = (binding: Binding) => {
    const list = bindingsByElement.get(binding.element);
    if (!list) return;
    const index = list.indexOf(binding);
    if (index !== -1) list.splice(index, 1);
    if (list.length === 0) tracked.delete(binding.element);
  };

  /** Drops the bindings made from `textNode` and returns them. */
  const releaseTextNode = (textNode: Text): Binding[] => {
    const bindings = bindingsByTextNode.get(textNode) ?? [];
    bindingsByTextNode.delete(textNode);
    for (const binding of bindings) {
      removeBinding(binding);
      const { start, end } = binding.range ?? {};
      const otherNode = start === textNode ? end : start;
      const others = otherNode && bindingsByTextNode.get(otherNode);
      if (others?.includes(binding)) others.splice(others.indexOf(binding), 1);
    }
    return bindings;
  };

  const skipText = (textNode: Text) => {
    const parent = textNode.parentElement;
    return !parent || SKIP_PARENTS.has(parent.tagName) || ignore(textNode);
  };

  /** Pairs START/END tokens across the given text nodes (in document order), binds and strips. */
  const processTextNodes = (nodes: Text[]): boolean => {
    let changed = false;
    const openTokens: OpenToken[] = [];
    const toStrip: { node: Text; value: string }[] = [];
    /**
     * Frameworks only write the text nodes that changed, so just one end of a translation may
     * carry its marker again. These are the previous bindings whose other end was left alone.
     */
    const halfUpdated: Binding[] = [];
    const updatedNodes = new Set(nodes);
    const isLeftAlone = (node: Text) => node.isConnected && !updatedNodes.has(node);
    const bindRange = (id: number, start: Text, end: Text) => {
      const element = commonAncestor(start, end);
      if (!element) return;
      addBinding({ id, element, kind: 'text', range: { start, end } }, [start, end]);
      changed = true;
    };

    for (const node of nodes) {
      const text = node.nodeValue ?? '';
      // Drop bindings created earlier from this node: its content was replaced.
      const previous = releaseTextNode(node);
      if (previous.length > 0) changed = true;
      halfUpdated.push(
        ...previous.filter(
          ({ range }) => range && (isLeftAlone(range.start) || isLeftAlone(range.end)),
        ),
      );
      if (!hasMarkers(text)) continue;
      toStrip.push({ node, value: strip(text) });

      for (const token of tokenize(text)) {
        if (token.type === 'start') {
          const startsNode = strip(text.slice(0, token.index)) === '';
          openTokens.push({ id: token.id, node, startsNode });
          continue;
        }
        const openToken = openTokens.pop();
        if (!openToken) {
          const half = halfUpdated.find(({ range }) => range?.end === node);
          if (half?.range && isLeftAlone(half.range.start)) {
            bindRange(half.id, half.range.start, node);
          }
          continue;
        }
        if (isTitleText(node)) continue;
        if (openToken.node !== node) {
          bindRange(openToken.id, openToken.node, node);
          continue;
        }
        const element = node.parentElement;
        if (!element) continue;
        const endsNode = strip(text.slice(token.index + token.length)) === '';
        const binding: Binding = { id: openToken.id, element, kind: 'text' };
        if (openToken.startsNode && endsNode) binding.textNode = node;
        addBinding(binding, [node]);
        changed = true;
      }
    }
    // Unmatched START: the value continues outside what we saw; unless its end was left alone,
    // bind its own parent.
    for (const openToken of openTokens) {
      const half = halfUpdated.find(({ range }) => range?.start === openToken.node);
      if (half?.range && isLeftAlone(half.range.end)) {
        bindRange(openToken.id, openToken.node, half.range.end);
        continue;
      }
      const element = openToken.node.parentElement;
      if (!element || element.tagName === 'TITLE') continue;
      addBinding({ id: openToken.id, element, kind: 'text' }, [openToken.node]);
      changed = true;
    }
    for (const { node, value } of toStrip) {
      strippedText.set(node, value);
      node.nodeValue = value;
      stripFieldValue(node.parentElement);
    }
    return changed || toStrip.length > 0;
  };

  const processAttribute = (element: Element, name: string): boolean => {
    const value = element.getAttribute(name);
    const previous = bindingsByElement
      .get(element)
      ?.filter((binding) => binding.kind === 'attribute' && binding.attribute === name);
    previous?.forEach(removeBinding);
    if (value === null || !hasMarkers(value)) return Boolean(previous?.length);
    for (const token of tokenize(value)) {
      if (token.type === 'start') {
        addBinding({ id: token.id, element, kind: 'attribute', attribute: name });
      }
    }
    const stripped = strip(value);
    const strippedValues = strippedAttributes.get(element) ?? new Map<string, string>();
    strippedValues.set(name, stripped);
    strippedAttributes.set(element, strippedValues);
    element.setAttribute(name, stripped);
    stripFieldValue(element);
    return true;
  };

  const processElementAttributes = (element: Element): boolean => {
    if (ignore(element)) return false;
    let changed = false;
    for (const attribute of Array.from(element.attributes)) {
      if (scannedAttributes.has(attribute.name.toLowerCase()) && hasMarkers(attribute.value)) {
        changed = processAttribute(element, attribute.name) || changed;
      }
    }
    // Only after the attributes: for a submit button, both are the same text.
    stripFieldValue(element);
    return changed;
  };

  const collectText = (node: Node, into: Text[]) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!skipText(node as Text)) into.push(node as Text);
      return;
    }
    const walker = root.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let next = walker.nextNode(); next; next = walker.nextNode()) {
      if (!skipText(next as Text)) into.push(next as Text);
    }
  };

  const collectElements = (node: Node, into: Element[]) => {
    if (!(node instanceof Element) || ignore(node)) return;
    into.push(node, ...Array.from(node.querySelectorAll('*')));
  };

  const processRoots = (texts: Text[], elements: Element[]): boolean => {
    const connectedTexts = [...new Set(texts)]
      .filter((textNode) => textNode.isConnected)
      .sort(documentOrder);
    let changed = processTextNodes(connectedTexts);
    for (const element of new Set(elements)) {
      // Re-attached elements keep their bindings but no longer carry markers: track them again.
      if (!tracked.has(element) && (bindingsByElement.get(element)?.length ?? 0) > 0) {
        tracked.add(element);
        changed = true;
      }
      changed = processElementAttributes(element) || changed;
    }
    return changed;
  };

  const scanDocument = () => {
    const texts: Text[] = [];
    const elements: Element[] = [];
    if (root.documentElement) {
      collectText(root.documentElement, texts);
      collectElements(root.documentElement, elements);
    }
    processRoots(texts, elements);
  };

  /** Forgets elements that left the page (one pass per batch, no per-node scans). */
  const releaseDisconnected = (): boolean => {
    let changed = false;
    for (const element of tracked) {
      if (!element.isConnected) {
        tracked.delete(element);
        changed = true;
      }
    }
    return changed;
  };

  const onMutations = (mutations: MutationRecord[]) => {
    const texts: Text[] = [];
    const elements: Element[] = [];
    let changed = false;
    let hasRemovals = false;
    for (const mutation of mutations) {
      if (mutation.type === 'characterData') {
        const textNode = mutation.target as Text;
        if (strippedText.get(textNode) === textNode.nodeValue) continue;
        strippedText.delete(textNode);
        if (!skipText(textNode)) texts.push(textNode);
      } else if (mutation.type === 'attributes') {
        const element = mutation.target as Element;
        const name = mutation.attributeName!;
        const isOwnWrite =
          strippedAttributes.get(element)?.get(name) === element.getAttribute(name);
        if (isOwnWrite || ignore(element)) continue;
        changed = processAttribute(element, name) || changed;
      } else {
        mutation.addedNodes.forEach((node) => {
          collectText(node, texts);
          collectElements(node, elements);
        });
        if (mutation.removedNodes.length > 0) hasRemovals = true;
      }
    }
    if (hasRemovals) changed = releaseDisconnected() || changed;
    changed = processRoots(texts, elements) || changed;
    if (changed) listeners.forEach((listener) => listener());
  };

  scanDocument();
  const observer = new MutationObserver(onMutations);
  const observe = () =>
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...scannedAttributes],
    });
  observe();

  const isLiveBound = (element: Element) =>
    element.isConnected && (bindingsByElement.get(element)?.length ?? 0) > 0;

  return {
    bindingsFor: (element) => [...(bindingsByElement.get(element) ?? [])],
    closestBound(target) {
      for (let element: Element | null = target; element; element = element.parentElement) {
        if (isLiveBound(element)) return element;
      }
      return null;
    },
    hasBindingWithin(container) {
      for (const element of tracked) {
        if (isLiveBound(element) && container.contains(element)) return true;
      }
      return false;
    },
    isInsideTranslation(element) {
      const isBefore = (a: Node, b: Node) =>
        Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      for (let outer = element.parentElement; outer; outer = outer.parentElement) {
        const surrounds = ({ range }: Binding) =>
          range?.start.isConnected &&
          range.end.isConnected &&
          isBefore(range.start, element) &&
          isBefore(element, range.end);
        if (bindingsByElement.get(outer)?.some(surrounds)) return true;
      }
      return false;
    },
    allBindings() {
      const result: Binding[] = [];
      for (const element of [...tracked]) {
        if (!element.isConnected) {
          tracked.delete(element);
          continue;
        }
        result.push(...(bindingsByElement.get(element) ?? []));
      }
      return result;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    addAttributes(names) {
      const added = names.map((name) => name.toLowerCase());
      if (added.every((name) => scannedAttributes.has(name))) return;
      added.forEach((name) => scannedAttributes.add(name));
      onMutations(observer.takeRecords());
      observer.disconnect();
      // Attributes only: the texts are stripped already, so scanning them would unbind them.
      const elements: Element[] = [];
      if (root.documentElement) collectElements(root.documentElement, elements);
      const changed = processRoots([], elements);
      observe();
      if (changed) listeners.forEach((listener) => listener());
    },
    disconnect() {
      observer.disconnect();
      listeners.clear();
    },
  };
}
