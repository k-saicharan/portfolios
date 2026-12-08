import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const htmlPath = path.join(rootDir, 'index.html');
const lockPath = path.join(rootDir, 'links.lock');

const html = fs.readFileSync(htmlPath, 'utf8');
const match = html.match(/<script type="application\/json" id="links">([\s\S]*?)<\/script>/);
if (!match) {
  console.error('ERROR: Missing <script type="application/json" id="links"> block in index.html');
  process.exit(1);
}

const data = JSON.parse(match[1]);
const lock = fs.existsSync(lockPath) ? JSON.parse(fs.readFileSync(lockPath, 'utf8')) : {};
const sha = (obj) => crypto.createHash('sha1').update(JSON.stringify(obj)).digest('hex').slice(0, 12);

// Extract all section/element IDs in index.html
const existingIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));

const errors = [];

// 1. Immutability check: locked slugs may never be removed or mutated
for (const [slug, expectedHash] of Object.entries(lock)) {
  if (!data.LINKS[slug]) {
    errors.push(`REMOVED locked slug: "${slug}"`);
  } else if (sha(data.LINKS[slug]) !== expectedHash) {
    errors.push(`MUTATED locked slug: "${slug}" (create a new slug instead of editing a frozen one)`);
  }
}

// 2. Integrity check: every proof ID in LINKS must exist in index.html
for (const [slug, entry] of Object.entries(data.LINKS)) {
  if (!Array.isArray(entry.ids) || entry.ids.length === 0) {
    errors.push(`EMPTY ids array in slug: "${slug}"`);
    continue;
  }
  for (const id of entry.ids) {
    if (!existingIds.has(id)) {
      errors.push(`MISSING section id "${id}" referenced by slug "${slug}"`);
    }
  }
}

// 3. NAV check: every NAV entry must exist in LINKS and NAV capped at 5
if (!Array.isArray(data.NAV) || data.NAV.length > 5) {
  errors.push(`NAV must be an array of at most 5 slugs (found ${data.NAV ? data.NAV.length : 'none'})`);
} else {
  for (const slug of data.NAV) {
    if (!data.LINKS[slug]) {
      errors.push(`NAV references unknown slug: "${slug}"`);
    }
  }
}

// 4. SHELF check: separate tabs (e.g. learning) must exist in LINKS; they sit outside the 5-lane NAV cap
for (const slug of data.SHELF || []) {
  if (!data.LINKS[slug]) errors.push(`SHELF references unknown slug: "${slug}"`);
}

if (errors.length) {
  console.error('LINK CONTRACT FAILED:\n- ' + errors.join('\n- '));
  process.exit(1);
}

if (process.argv.includes('--lock')) {
  const nextLock = Object.fromEntries(
    Object.entries(data.LINKS).map(([slug, entry]) => [slug, sha(entry)])
  );
  fs.writeFileSync(lockPath, JSON.stringify(nextLock, null, 2) + '\n', 'utf8');
  console.log(`LOCKED ${Object.keys(nextLock).length} slugs into links.lock:`, Object.keys(nextLock).join(', '));
} else {
  console.log(`OK: ${Object.keys(data.LINKS).length} slugs verified (${Object.keys(lock).length} locked), NAV=[${data.NAV.join(', ')}]`);
}
