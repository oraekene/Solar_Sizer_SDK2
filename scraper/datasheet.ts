// The datasheet lookup of the enrichment ladder (docs/scraper-design.md 4.4).
// A candidate with a known brand and model is searched on the web, the
// manufacturer or official product page wins, and the specification table on
// that page is read with the same normaliser the adapters use. A value found
// this way carries datasheet provenance, so it outranks every seller
// statement and the candidate names the page it came from.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchBinary, fetchText } from './http.ts';
import { isSpecLabel, normalizeSpecs } from './specs.ts';
import type { SpecMap } from './specs.ts';

export type SearchResult = {
  title: string;
  url: string;
};

// A classifieds or marketplace page is not a datasheet. The official brand
// page is found by the brand word in its hostname, so these are only the
// sites that must never pass even when the brand word sits in the host.
const MARKETPLACES = [
  'jiji.ng',
  'jumia.com.ng',
  'jumia.com',
  'konga.com',
  'olx.com',
  'facebook.com',
  'instagram.com',
  'youtube.com',
  'alibaba.com',
  'aliexpress.com',
  'amazon.com',
  'ebay.com',
  'solarshopnigeria.com',
];

// A brand name is short, so the ordinary words of a product title are skipped
// before one is treated as the brand.
const GENERIC_WORDS = new Set([
  'solar',
  'battery',
  'batteries',
  'panel',
  'panels',
  'module',
  'modules',
  'lithium',
  'lifepo4',
  'ion',
  'power',
  'energy',
  'storage',
  'inverter',
  'deep',
  'cycle',
  'mono',
  'poly',
  'crystalline',
  'portable',
  'rechargeable',
  'home',
  'system',
  'with',
  'and',
  'the',
  'for',
  'new',
  'original',
  'genuine',
  'smart',
  'high',
  'capacity',
  'voltage',
  'series',
  'model',
  'lifepo',
  'lfp',
  'bms',
  'mppt',
  'pwm',
  'kwh',
]);

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const point = Number.parseInt(code.slice(2), 16);
      return Number.isFinite(point) ? String.fromCodePoint(point) : match;
    }
    if (code.startsWith('#')) {
      const point = Number.parseInt(code.slice(1), 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

export function stripHtml(value: string): string {
  return decodeEntities(
    value
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

// Bing wraps every result in a redirect such as
// /ck/a?...&u=a1aHR0cHM6Ly8... where the u value is the base64url of the
// target. A direct link is returned unchanged.
export function decodeBingLink(href: string): string {
  const clean = href.replace(/&amp;/g, '&');
  const encoded = clean.match(/[?&]u=a1([A-Za-z0-9_-]+)/)?.[1];
  if (encoded) {
    try {
      const url = Buffer.from(encoded, 'base64url').toString('utf8');
      return /^https?:\/\//i.test(url) ? url : '';
    } catch {
      return '';
    }
  }
  return /^https?:\/\//i.test(clean) ? clean : '';
}

export function parseBingResults(html: string): SearchResult[] {
  const results: SearchResult[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(
    /<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const url = decodeBingLink(match[1]);
    const title = stripHtml(match[2]);
    if (!url || !title || seen.has(url)) continue;
    seen.add(url);
    results.push({ title, url });
  }
  return results;
}

// The words of a product name that can name its brand. The first one that is
// not a generic product word and is long enough to be a brand is kept.
export function brandWords(name: string, aliases: Record<string, string[]> = {}): string[] {
  const normal = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const words = name
    .toLowerCase()
    .split(/[^a-z0-9.]+/)
    .map((word) => word.replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);

  const found: string[] = [];
  for (const word of words) {
    const letters = word.replace(/[0-9]/g, '');
    if (letters.length < 3) continue;
    if (GENERIC_WORDS.has(word) || GENERIC_WORDS.has(letters)) continue;
    found.push(word);
    if (found.length >= 3) break;
  }

  // The watchlist aliases catch a brand that the title spells differently.
  const lowerName = name.toLowerCase();
  for (const [canonical, list] of Object.entries(aliases)) {
    const spellings = [canonical, ...list];
    if (!spellings.some((spelling) => lowerName.includes(spelling.toLowerCase()))) continue;
    const token = normal(canonical);
    if (token.length >= 3 && !found.includes(token)) found.unshift(token);
  }

  return [...new Set(found)];
}

// The unit of a number, and the scale that puts two values of the same kind
// in one unit. A page writes 2560 Wh where a title writes 2.5 kWh, so the
// values are compared after the scale is applied.
const UNITS: Record<string, { kind: string; scale: number }> = {
  kwh: { kind: 'energy', scale: 1000 },
  wh: { kind: 'energy', scale: 1 },
  ah: { kind: 'charge', scale: 1 },
  v: { kind: 'voltage', scale: 1 },
  volts: { kind: 'voltage', scale: 1 },
  w: { kind: 'power', scale: 1 },
  kw: { kind: 'power', scale: 1000 },
  kva: { kind: 'apparent', scale: 1000 },
};

const NUMBER_WITH_UNIT = /(\d+(?:\.\d+)?)\s*(kwh|wh|ah|kw|kva|volts|w|v)\b/gi;

// A number with its unit that a product name states, e.g. 2.5 kWh.
export type ModelNumber = { value: number; kind: string };

export function modelNumbers(name: string): ModelNumber[] {
  const numbers: ModelNumber[] = [];
  for (const match of name.matchAll(NUMBER_WITH_UNIT)) {
    const unit = UNITS[match[2].toLowerCase()];
    if (!unit) continue;
    numbers.push({ value: Number(match[1]) * unit.scale, kind: unit.kind });
  }
  return numbers;
}

// The model codes of a product name, e.g. LPF-2110.
export function modelCodes(name: string): string[] {
  const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const codes: string[] = [];
  for (const match of name.matchAll(/\b([a-z]{2,}-?\d{3,}[a-z0-9-]*)\b/gi)) {
    codes.push(compact(match[1]));
  }
  return [...new Set(codes)];
}

// A seller rounds and a manufacturer does not, so a title of 2.5 kWh names
// the product of a page that states 2.56 kWh. The values are close enough to
// be the same product when they differ by five percent or less.
const NUMBER_TOLERANCE = 0.05;

function sameNumber(left: ModelNumber, right: ModelNumber): boolean {
  if (left.kind !== right.kind) return false;
  const scale = Math.max(Math.abs(left.value), Math.abs(right.value));
  if (scale === 0) return true;
  return Math.abs(left.value - right.value) / scale <= NUMBER_TOLERANCE;
}

// The page must repeat a number or a model code of the product name, so a
// page of another product of the same brand cannot pass.
export function pageNamesModel(name: string, plain: string): boolean {
  const codes = modelCodes(name);
  const numbers = modelNumbers(name);
  if (codes.length === 0 && numbers.length === 0) return true;

  const compact = plain.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (codes.some((code) => compact.includes(code))) return true;

  const pageNumbers: ModelNumber[] = [];
  for (const match of plain.matchAll(NUMBER_WITH_UNIT)) {
    const unit = UNITS[match[2].toLowerCase()];
    if (!unit) continue;
    pageNumbers.push({ value: Number(match[1]) * unit.scale, kind: unit.kind });
  }
  return numbers.some((number) => pageNumbers.some((value) => sameNumber(number, value)));
}

export function isMarketplace(host: string): boolean {
  const clean = host.toLowerCase().replace(/^www\./, '');
  return MARKETPLACES.some((site) => clean === site || clean.endsWith(`.${site}`));
}

// Only a result on a host that carries the brand word can be the official
// page of that brand. A seller or a blog never passes this gate.
export function officialResults(
  name: string,
  results: SearchResult[],
  aliases: Record<string, string[]> = {},
): SearchResult[] {
  const words = brandWords(name, aliases).map((word) => word.replace(/[^a-z0-9]/g, ''));
  return results.filter((result) => {
    let host: string;
    try {
      host = new URL(result.url).hostname;
    } catch {
      return false;
    }
    if (isMarketplace(host)) return false;
    const compact = host.toLowerCase().replace(/[^a-z0-9]/g, '');
    return words.some((word) => word.length >= 4 && compact.includes(word));
  });
}

// A specification table or a definition list, in the shapes the Nigerian
// shops and the manufacturer sites use.
export function parseSpecPairs(html: string): Record<string, string> {
  const clean = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const pairs: Record<string, string> = {};
  const put = (label: string, value: string) => {
    const key = label.replace(/\s+/g, ' ').trim();
    const text = value.replace(/\s+/g, ' ').trim();
    if (!key || !text || key.length > 80 || text.length > 200) return;
    if (pairs[key] === undefined) pairs[key] = text;
  };

  for (const match of clean.matchAll(
    /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi,
  )) {
    put(stripHtml(match[1]), stripHtml(match[2]));
  }

  for (const match of clean.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...match[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) =>
      stripHtml(cell[1]),
    );
    if (cells.length < 2) continue;
    // A table often puts the field name in its own row, so a cell that names
    // a field is not the value of the row before it.
    if (isSpecLabel(cells[1]) && !isSpecLabel(cells[0])) continue;
    // A row with more than one number belongs to a table with several
    // models, so the right column cannot be told from the row.
    if ((cells[1].match(/[0-9]+(?:\.[0-9]+)?/g) ?? []).length > 1) continue;
    put(cells[0], cells[1]);
  }

  for (const match of clean.matchAll(
    /<span[^>]*>([^<]{1,70}):<\/span>\s*<span[^>]*>([^<]{1,120})<\/span>/gi,
  )) {
    put(stripHtml(match[1]), stripHtml(match[2]));
  }

  return pairs;
}

// The lines of a text document, where one label carries one value. A line
// with more than one number belongs to a table with several models, so it is
// left out, because the right column cannot be told from the text. A label
// that appears twice belongs to two models as well, so it is left out too. A
// long label is a sentence of the manual and not the name of a field, so the
// number in it is not a specification.
export function parseSpecLines(text: string): Record<string, string> {
  const values = new Map<string, string[]>();
  for (const line of text.split(/\r?\n/)) {
    const clean = line.replace(/\s+/g, ' ').trim();
    if (!clean || clean.length > 200) continue;
    const numbers = clean.match(/[0-9]+(?:\.[0-9]+)?/g);
    if (!numbers || numbers.length !== 1) continue;
    const label = clean
      .slice(0, clean.indexOf(numbers[0]))
      .replace(/[^A-Za-z0-9%()/ .+-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!label || label.length > 40) continue;
    const value = clean.slice(clean.indexOf(numbers[0])).trim();
    const list = values.get(label) ?? [];
    list.push(value);
    values.set(label, list);
  }

  const pairs: Record<string, string> = {};
  for (const [label, list] of values) {
    if (list.length === 1) pairs[label] = list[0];
  }
  return pairs;
}

// The gates every source of evidence must pass: the page names the brand, it
// carries a model number from the title and it states a field the candidate
// still needs.
function readDatasheetText(
  name: string,
  plain: string,
  pairs: Record<string, string>,
  wanted: string[],
  aliases: Record<string, string[]> = {},
): SpecMap | null {
  const specs = normalizeSpecs(pairs);
  const lower = plain.toLowerCase().replace(/\s+/g, ' ');
  const compact = lower.replace(/[^a-z0-9]/g, '');

  const brandFound = brandWords(name, aliases).some((word) => {
    const token = word.replace(/[^a-z0-9]/g, '');
    return token.length >= 4 && (lower.includes(word) || compact.includes(token));
  });
  if (!brandFound) return null;

  if (!pageNamesModel(name, plain)) return null;

  if (wanted.length > 0 && !wanted.some((field) => specs[field] !== undefined)) {
    return null;
  }

  return specs;
}

// Reads one page and returns the values only when the page names the brand,
// carries a model number from the title and states a field the candidate
// still needs. A page that fails one gate is not evidence.
export function readDatasheetPage(
  options: {
    name: string;
    html: string;
    wanted: string[];
    aliases?: Record<string, string[]>;
  },
): SpecMap | null {
  return readDatasheetText(
    options.name,
    stripHtml(options.html),
    parseSpecPairs(options.html),
    options.wanted,
    options.aliases,
  );
}

// Bing answers a plain fetch with a page of links that have nothing to do
// with the query, so the search runs in headless Chrome. Chrome is already
// installed on the machine that runs the scraper, and the page is only read
// as text.
const CHROME_PATHS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

export function chromeBinary(): string | null {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  for (const path of CHROME_PATHS) {
    if (existsSync(path)) return path;
  }
  return null;
}

// The rendered page of one search or one product page. A fresh profile is
// used, so the search never touches the profile of the owner.
export async function fetchBrowserHtml(url: string): Promise<string> {
  const binary = chromeBinary();
  if (!binary) return '';
  return new Promise((resolve) => {
    const child = spawn(
      binary,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        `--user-data-dir=${join(tmpdir(), 'solar-sizer-search')}`,
        '--virtual-time-budget=8000',
        '--dump-dom',
        url,
      ],
      { windowsHide: true },
    );
    let html = '';
    child.stdout.on('data', (chunk) => {
      html += chunk.toString();
    });
    const timer = setTimeout(() => child.kill(), 30_000);
    child.on('close', () => {
      clearTimeout(timer);
      resolve(html);
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve('');
    });
  });
}

// The text of a manufacturer PDF. The `lit` tool reads the file, so no
// library is added to the project.
export async function readPdfText(url: string): Promise<string | null> {
  const binary = process.env.LIT_PATH ?? 'lit';
  const response = await fetchBinary(url);
  if (response.status !== 200 || !response.bytes) return null;
  if (response.content_type && !/pdf/i.test(response.content_type)) return null;

  const file = join(tmpdir(), `solar-sizer-datasheet-${Date.now()}.pdf`);
  await writeFile(file, response.bytes);
  try {
    return await new Promise<string | null>((resolve) => {
      const child = spawn(binary, ['parse', file, '--no-ocr', '-q'], { windowsHide: true });
      let text = '';
      child.stdout.on('data', (chunk) => {
        text += chunk.toString();
      });
      const timer = setTimeout(() => child.kill(), 60_000);
      child.on('close', () => {
        clearTimeout(timer);
        resolve(text.trim() ? text : null);
      });
      child.on('error', () => {
        clearTimeout(timer);
        resolve(null);
      });
    });
  } finally {
    await unlink(file).catch(() => {});
  }
}

// Reads the text of a document, such as the text of a manufacturer PDF.
export function readDatasheetLines(
  options: {
    name: string;
    text: string;
    wanted: string[];
    aliases?: Record<string, string[]>;
  },
): SpecMap | null {
  return readDatasheetText(
    options.name,
    options.text,
    parseSpecLines(options.text),
    options.wanted,
    options.aliases,
  );
}

// Reads one PDF and returns the values only when the document names the
// brand, carries a model number from the title and states a field the
// candidate still needs.
export async function readDatasheetPdf(
  options: {
    name: string;
    url: string;
    wanted: string[];
    aliases?: Record<string, string[]>;
  },
): Promise<SpecMap | null> {
  const text = await readPdfText(options.url);
  if (!text) return null;
  return readDatasheetLines({
    name: options.name,
    text,
    wanted: options.wanted,
    aliases: options.aliases,
  });
}

// The search page. It needs no key, and the browser keeps the request slow
// enough to look like a person reading the page.
export async function searchDatasheets(name: string): Promise<SearchResult[]> {
  const query = `${name} datasheet specifications`.slice(0, 160);
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}`;
  const html = await fetchBrowserHtml(url);
  if (html) return parseBingResults(html);

  // A machine without Chrome falls back to the paced client.
  const response = await fetchText(url);
  if (response.status !== 200 || !response.html) return [];
  return parseBingResults(response.html);
}