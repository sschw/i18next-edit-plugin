// Asserts the always-bundled core (dist/index.js plus every chunk it imports
// statically) stays tiny and contains no editor code. The lazily imported
// editor chunk is excluded.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

const entry = 'dist/index.js';
const limit = Number(process.env.MAX_CORE_BYTES ?? 2048);

const files = [];
const visit = (file) => {
  if (files.includes(file)) return;
  files.push(file);
  const code = readFileSync(file, 'utf8');
  // Static imports only: `from "./x.js"` and side-effect `import "./x.js"`, never `import("./x.js")`.
  for (const m of code.matchAll(/(?:\bfrom\s*|\bimport\s*)["'](\.[^"']+)["']/g)) {
    visit(join(dirname(file), m[1]));
  }
};
visit(entry);

const code = files.map((f) => readFileSync(f, 'utf8')).join('\n');
const size = gzipSync(code, { level: 9 }).length;
const leaked = ['jsonc-parser', 'fflate', 'attachShadow', 'MutationObserver'].filter((s) =>
  code.includes(s),
);

console.log(`core (${files.join(', ')}): ${size} bytes min+gzip (limit ${limit})`);
if (leaked.length) {
  console.error(`Editor code leaked into the core bundle: ${leaked.join(', ')}`);
  process.exit(1);
}
if (size > limit) {
  console.error(`Core bundle is ${size - limit} bytes over the limit.`);
  process.exit(1);
}
