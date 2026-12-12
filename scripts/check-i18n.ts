import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type JsonRecord = Record<string, unknown>;

function flattenKeys(obj: JsonRecord, prefix = ''): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      for (const [ck, cv] of flattenKeys(v as JsonRecord, key)) {
        out.set(ck, cv);
      }
    } else {
      out.set(key, v);
    }
  }
  return out;
}

function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      files.push(full);
    }
  }
  return files;
}

function extractTranslationKeys(sourceDir: string, root: string): Map<string, string[]> {
  const keyToLocations = new Map<string, string[]>();
  // Match t('key') / t("key") / i18n.t('key') preceded by non-identifier char, including multiline calls
  const callRegex = /(?:^|[^A-Za-z0-9_$])(?:i18n\.)?t\(\s*(['"])([A-Za-z0-9_.-]+)\1/gs;

  for (const file of collectSourceFiles(sourceDir)) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(root, file).replace(/\\/g, '/');
    let match: RegExpExecArray | null;
    callRegex.lastIndex = 0;
    while ((match = callRegex.exec(content)) !== null) {
      const key = match[2];
      // Ignore single-segment placeholders if any accidental test helper; all locale keys are dotted
      if (!key.includes('.')) continue;
      const callOffset = Math.max(0, match[0].indexOf('t('));
      const lineNumber = content.slice(0, match.index + callOffset).split(/\r?\n/).length;
      const list = keyToLocations.get(key) ?? [];
      list.push(`${rel}:${lineNumber}`);
      keyToLocations.set(key, list);
    }
  }
  return keyToLocations;
}

function main(): void {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(scriptDir, '..');
  const srcDir = path.resolve(root, 'client/src');
  const enPath = path.resolve(root, 'client/src/locales/en.json');
  const mrPath = path.resolve(root, 'client/src/locales/mr.json');
  const hiPath = path.resolve(root, 'client/src/locales/hi.json');

  const enJson = JSON.parse(fs.readFileSync(enPath, 'utf8')) as JsonRecord;
  const mrJson = JSON.parse(fs.readFileSync(mrPath, 'utf8')) as JsonRecord;
  const hiJson = JSON.parse(fs.readFileSync(hiPath, 'utf8')) as JsonRecord;

  const enKeys = flattenKeys(enJson);
  const mrKeys = flattenKeys(mrJson);
  const hiKeys = flattenKeys(hiJson);
  const usedKeys = extractTranslationKeys(srcDir, root);

  const missingInEn: Array<{ key: string; locations: string[] }> = [];
  const missingInMr: Array<{ key: string; locations: string[] }> = [];
  const missingInHi: Array<{ key: string; locations: string[] }> = [];

  for (const [key, locations] of usedKeys.entries()) {
    if (!enKeys.has(key)) missingInEn.push({ key, locations });
    if (!mrKeys.has(key)) missingInMr.push({ key, locations });
    if (!hiKeys.has(key)) missingInHi.push({ key, locations });
  }

  const allLocaleKeys = new Set<string>([
    ...enKeys.keys(),
    ...mrKeys.keys(),
    ...hiKeys.keys()
  ]);

  const missingFromEn = Array.from(allLocaleKeys).filter((k) => !enKeys.has(k));
  const missingFromMr = Array.from(allLocaleKeys).filter((k) => !mrKeys.has(k));
  const missingFromHi = Array.from(allLocaleKeys).filter((k) => !hiKeys.has(k));

  let hasError = false;

  if (missingInEn.length > 0) {
    hasError = true;
    console.error(`Missing used keys in en.json (${missingInEn.length}):`);
    for (const item of missingInEn) {
      console.error(`  - ${item.key} (used at ${item.locations.join(', ')})`);
    }
  }

  if (missingInMr.length > 0) {
    hasError = true;
    console.error(`Missing used keys in mr.json (${missingInMr.length}):`);
    for (const item of missingInMr) {
      console.error(`  - ${item.key} (used at ${item.locations.join(', ')})`);
    }
  }

  if (missingInHi.length > 0) {
    hasError = true;
    console.error(`Missing used keys in hi.json (${missingInHi.length}):`);
    for (const item of missingInHi) {
      console.error(`  - ${item.key} (used at ${item.locations.join(', ')})`);
    }
  }

  if (missingFromEn.length > 0) {
    hasError = true;
    console.error(`Keys in mr.json/hi.json missing from en.json (${missingFromEn.length}):`);
    for (const k of missingFromEn) {
      console.error(`  - ${k}`);
    }
  }

  if (missingFromMr.length > 0) {
    hasError = true;
    console.error(`Keys in en.json/hi.json missing from mr.json (${missingFromMr.length}):`);
    for (const k of missingFromMr) {
      console.error(`  - ${k}`);
    }
  }

  if (missingFromHi.length > 0) {
    hasError = true;
    console.error(`Keys in en.json/mr.json missing from hi.json (${missingFromHi.length}):`);
    for (const k of missingFromHi) {
      console.error(`  - ${k}`);
    }
  }

  if (hasError) {
    process.exit(1);
  }

  console.log(
    `i18n check passed: ${usedKeys.size} keys used in client/src, ${enKeys.size} keys matched across en.json, mr.json, and hi.json.`
  );
}

main();
