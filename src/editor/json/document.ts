import {
  applyEdits,
  findNodeAtLocation,
  modify,
  parseTree,
  type Node as JsonNode,
} from 'jsonc-parser';

export interface JsonFormat {
  indent: string;
  eol: '\n' | '\r\n';
  finalNewline: boolean;
}

/**
 * Sibling key order used to place a new key: either the order for the leaf's
 * parent, or a function returning the order for any insertion path (needed
 * when missing parent objects are created).
 */
export type ReferenceOrder = string[] | ((insertPath: JsonPath) => string[]);

/** Path into a JSON document; numbers index into arrays. */
export type JsonPath = (string | number)[];

const DEFAULT_FORMAT: JsonFormat = { indent: '  ', eol: '\n', finalNewline: true };

function normalizeIndent(indent: string | number | undefined): string | undefined {
  return typeof indent === 'number' ? ' '.repeat(indent) : indent;
}

export function detectFormat(
  text: string,
  fallback: { indent?: string | number; eol?: '\n' | '\r\n'; finalNewline?: boolean } = {},
): JsonFormat {
  const base: JsonFormat = {
    indent: normalizeIndent(fallback.indent) ?? DEFAULT_FORMAT.indent,
    eol: fallback.eol ?? DEFAULT_FORMAT.eol,
    finalNewline: fallback.finalNewline ?? DEFAULT_FORMAT.finalNewline,
  };
  if (!text.includes('\n')) return base;
  const indentMatch = /\n([ \t]+)\S/.exec(text);
  return {
    indent: indentMatch?.[1] ?? base.indent,
    eol: text.includes('\r\n') ? '\r\n' : '\n',
    finalNewline: /\r?\n$/.test(text),
  };
}

export function fromObject(obj: object, format: JsonFormat): string {
  const json = JSON.stringify(obj, null, format.indent).replace(/\n/g, format.eol);
  return format.finalNewline ? json + format.eol : json;
}

function objectProperty(node: JsonNode | undefined, key: string): JsonNode | undefined {
  if (node?.type !== 'object') return undefined;
  for (const property of node.children ?? []) {
    if (property.children?.[0]?.value === key) return property.children[1];
  }
  return undefined;
}

function propertyKeys(node: JsonNode | undefined): string[] {
  if (node?.type !== 'object') return [];
  return (node.children ?? []).map((property) => String(property.children?.[0]?.value));
}

const isContainer = (n: JsonNode | undefined) => n?.type === 'object' || n?.type === 'array';

/** Resolves a key the way i18next looks it up: flat keys first, then nested paths (arrays too). */
export function resolveKeyPath(
  text: string,
  key: string,
  keySeparator: string | false,
): JsonPath | null {
  const root = parseTree(text);
  if (keySeparator === false) {
    const valueNode = objectProperty(root, key);
    return valueNode && !isContainer(valueNode) ? [key] : null;
  }
  const find = (node: JsonNode | undefined, parts: string[]): JsonPath | null => {
    if (node?.type === 'array') {
      const head = parts[0]!;
      if (!/^\d+$/.test(head)) return null;
      const index = Number(head);
      const child = node.children?.[index];
      if (!child) return null;
      if (parts.length === 1) return isContainer(child) ? null : [index];
      const rest = find(child, parts.slice(1));
      return rest ? [index, ...rest] : null;
    }
    for (let i = parts.length; i >= 1; i--) {
      const candidate = parts.slice(0, i).join(keySeparator);
      const child = objectProperty(node, candidate);
      if (!child) continue;
      if (i === parts.length) {
        if (!isContainer(child)) return [candidate];
        continue;
      }
      if (isContainer(child)) {
        const rest = find(child, parts.slice(i));
        if (rest) return [candidate, ...rest];
      }
    }
    return null;
  };
  return find(root, key.split(keySeparator));
}

export function defaultKeyPath(key: string, keySeparator: string | false): string[] {
  return keySeparator === false ? [key] : key.split(keySeparator);
}

/** Keys of the object that holds `path`'s last segment, in document order. */
export function siblingKeys(text: string, path: JsonPath): string[] {
  const root = parseTree(text);
  const parent = path.length > 1 ? findNodeAtLocation(root!, path.slice(0, -1)) : root;
  return propertyKeys(parent);
}

/** Puts `key` right after the nearest key that precedes it in the reference `order`. */
function insertionIndex(order: string[] | undefined, key: string, existing: string[]): number {
  if (!order) return existing.length;
  const orderIndex = order.indexOf(key);
  if (orderIndex === -1) return existing.length;
  for (let before = orderIndex - 1; before >= 0; before--) {
    const existingIndex = existing.indexOf(order[before]!);
    if (existingIndex !== -1) return existingIndex + 1;
  }
  return 0;
}

/**
 * Walks `path` as far as existing objects/arrays go. Returns the deepest one and its
 * depth: that's where a new property lands.
 */
function deepestContainer(
  root: JsonNode | undefined,
  path: JsonPath,
): { node: JsonNode | undefined; depth: number } {
  let depth = 0;
  let node = root;
  while (depth < path.length - 1) {
    const segment = path[depth]!;
    const child =
      typeof segment === 'number'
        ? node?.type === 'array'
          ? node.children?.[segment]
          : undefined
        : objectProperty(node, segment);
    if (!isContainer(child)) break;
    node = child;
    depth++;
  }
  return { node, depth };
}

export function setValue(
  text: string,
  path: JsonPath,
  value: string,
  format: JsonFormat,
  referenceOrder?: ReferenceOrder,
): string {
  const { node, depth } = deepestContainer(parseTree(text), path);
  // Array positions must line up with the source: never let a write land at a different index.
  const insertAt = path[depth];
  if (
    typeof insertAt === 'number' &&
    (node?.type !== 'array' || insertAt > (node.children?.length ?? 0))
  ) {
    throw new Error(`Array index ${insertAt} does not exist in the target file`);
  }
  for (const segment of path.slice(depth + 1)) {
    if (typeof segment === 'number' && segment !== 0) {
      throw new Error(`Array index ${segment} does not exist in the target file`);
    }
  }
  const insertPath = path.slice(0, depth + 1);
  const order =
    typeof referenceOrder === 'function'
      ? referenceOrder(insertPath)
      : depth === path.length - 1
        ? referenceOrder
        : undefined;

  const edits = modify(text, path, value, {
    formattingOptions: {
      insertSpaces: format.indent !== '\t',
      tabSize: format.indent === '\t' ? 1 : format.indent.length,
      eol: format.eol,
    },
    getInsertionIndex: (existing) => insertionIndex(order, String(path[depth]), existing),
  });
  return applyEdits(text, edits);
}

function serializeSorted(node: JsonNode, text: string, format: JsonFormat, level: number): string {
  const pad = format.indent.repeat(level + 1);
  const end = format.indent.repeat(level);
  const sourceOf = (part: JsonNode) => text.slice(part.offset, part.offset + part.length);
  if (node.type === 'object') {
    const properties = [...(node.children ?? [])].sort((a, b) => {
      const keyA = String(a.children?.[0]?.value);
      const keyB = String(b.children?.[0]?.value);
      return keyA < keyB ? -1 : keyA > keyB ? 1 : 0;
    });
    if (properties.length === 0) return '{}';
    const body = properties.map((property) => {
      const [keyNode, valueNode] = property.children as [JsonNode, JsonNode];
      return `${pad}${sourceOf(keyNode)}: ${serializeSorted(valueNode, text, format, level + 1)}`;
    });
    return `{${format.eol}${body.join(`,${format.eol}`)}${format.eol}${end}}`;
  }
  if (node.type === 'array') {
    const items = node.children ?? [];
    if (items.length === 0) return '[]';
    const body = items.map((item) => pad + serializeSorted(item, text, format, level + 1));
    return `[${format.eol}${body.join(`,${format.eol}`)}${format.eol}${end}]`;
  }
  return sourceOf(node);
}

export function sortDocument(text: string, format: JsonFormat): string {
  const root = parseTree(text);
  if (!root) return text;
  const out = serializeSorted(root, text, format, 0);
  return format.finalNewline ? out + format.eol : out;
}
