const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Fills `{{lng}}` and `{{ns}}` in a path template such as `{{lng}}/{{ns}}.json`. */
export function fillTemplate(template: string, lng: string, ns: string): string {
  return template.replace(/\{\{\s*lng\s*\}\}/g, lng).replace(/\{\{\s*ns\s*\}\}/g, ns);
}

/** Placeholders, nesting and markup that a translation should normally keep. */
function templateTokens(text: string, prefix: string, suffix: string): string[] {
  const matches: { index: number; token: string }[] = [];
  const collect = (pattern: RegExp, normalize: (match: RegExpExecArray) => string) => {
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
      matches.push({ index: match.index, token: normalize(match) });
    }
  };
  const interpolation = new RegExp(
    `${escapeRegExp(prefix)}([\\s\\S]*?)${escapeRegExp(suffix)}`,
    'g',
  );
  collect(interpolation, (match) => `${prefix}${match[1]!.trim()}${suffix}`);
  collect(/\$t\([^)]*\)/g, (match) => match[0]);
  collect(/<\/?[a-zA-Z0-9][\w-]*\s*\/?>/g, (match) => match[0].replace(/\s+/g, ''));
  return matches.sort((a, b) => a.index - b.index).map((found) => found.token);
}

/** Tokens of `from` that `other` doesn't have (as a multiset: duplicates count). */
function subtract(from: string[], other: string[]): string[] {
  const unmatched = [...other];
  const result: string[] = [];
  for (const token of from) {
    const index = unmatched.indexOf(token);
    if (index === -1) result.push(token);
    else unmatched.splice(index, 1);
  }
  return result;
}

export function diffTemplateTokens(
  original: string,
  edited: string,
  interpolation: { prefix?: string; suffix?: string } = {},
): { missing: string[]; added: string[] } {
  const prefix = interpolation.prefix ?? '{{';
  const suffix = interpolation.suffix ?? '}}';
  const originalTokens = templateTokens(original, prefix, suffix);
  const editedTokens = templateTokens(edited, prefix, suffix);
  return {
    missing: subtract(originalTokens, editedTokens),
    added: subtract(editedTokens, originalTokens),
  };
}
