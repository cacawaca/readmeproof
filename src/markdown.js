// A small Markdown reader: just enough structure to find links, headings and code without
// being fooled by examples inside code. Positions refer to text with "\n" line ends.

const blank = (s) => s.replace(/[^\n]/g, ' ');

export function parseMarkdown(source) {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const starts = [];
  let offset = 0;
  for (const line of lines) { starts.push(offset); offset += line.length + 1; }
  const doc = { text, lines, starts, blocks: [], spans: [], comments: [] };

  const { prose, blocks } = splitBlocks(lines);
  doc.blocks = blocks;
  doc.masked = maskInline(prose.join('\n'), doc);
  doc.headings = findHeadings(doc);
  doc.definitions = findDefinitions(doc);
  doc.links = [...markdownLinks(doc), ...referenceLinks(doc), ...htmlLinks(doc), ...bareUrls(doc)];
  return doc;
}

export function positionOf(doc, index) {
  let low = 0;
  let high = doc.starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (doc.starts[middle] <= index) low = middle; else high = middle - 1;
  }
  return { line: low + 1, column: index - doc.starts[low] + 1 };
}

// Replaces front matter and code blocks with spaces and returns the code blocks separately.
function splitBlocks(lines) {
  const prose = [...lines];
  const blocks = [];
  let i = 0;
  if (lines[0]?.trimEnd() === '---') {
    const end = lines.findIndex((line, n) => n > 0 && /^(---|\.\.\.)\s*$/.test(line));
    if (end > 0) for (; i <= end; i++) prose[i] = '';
  }
  let inList = false;
  let previousBlank = true;
  for (; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^((?:\s*>)*\s*(?:(?:[-*+]|\d+[.)])\s+)*)(`{3,}|~{3,})\s*([^`]*)$/.exec(line);
    if (fence && !(previousBlank && !inList && /^(?: {4,}|\t)/.test(line))) {
      const [, prefix, marker, info] = fence;
      // A deeper indented fence belongs to the content (help texts pasted into a block do this).
      const close = new RegExp(`^(?:\\s{0,3}>)*\\s{0,${prefix.length + 3}}\\${marker[0]}{${marker.length},}\\s*$`);
      let end = i + 1;
      while (end < lines.length && !close.test(lines[end])) end++;
      const indent = prefix.length;
      const quoted = prefix.includes('>');
      const code = lines.slice(i + 1, end).map((l) => (quoted ? l.replace(/^\s*>\s?/, '') : l.slice(Math.min(indent, l.search(/\S|$/)))));
      blocks.push({ lang: info.trim().split(/[\s{,]/)[0].toLowerCase(), code, line: i + 2, fence: i + 1, end: Math.min(end, lines.length - 1) + 1 });
      for (let n = i; n <= Math.min(end, lines.length - 1); n++) prose[n] = '';
      i = end;
      previousBlank = false;
      continue;
    }
    if (!line.trim()) { previousBlank = true; continue; }
    if (/^\s*(?:[-*+]|\d+[.)])\s/.test(line)) inList = true;
    else if (previousBlank && !/^\s{2,}/.test(line)) inList = false;
    if (!inList && previousBlank && /^(?: {4}|\t)/.test(line)) {
      const first = i;
      while (i < lines.length && (/^(?: {4}|\t)/.test(lines[i]) || (!lines[i].trim() && /^(?: {4}|\t)/.test(lines[i + 1] ?? '')))) prose[i++] = '';
      blocks.push({ lang: '', code: lines.slice(first, i).map((l) => l.replace(/^(?: {4}|\t)/, '')), line: first + 1, fence: first + 1, end: i });
      i--;
      continue;
    }
    previousBlank = false;
  }
  // Keep offsets equal to the original text.
  return { prose: prose.map((line, n) => (line === lines[n] ? line : blank(lines[n]))), blocks };
}

// Hides code spans and comments, keeping every other character at its place.
function maskInline(prose, doc) {
  let out = '';
  let i = 0;
  while (i < prose.length) {
    const char = prose[i];
    if (char === '\\' && i + 1 < prose.length) { out += prose[i + 1] === '\n' ? '\\\n' : '  '; i += 2; continue; }
    if (char === '`') {
      const run = /^`+/.exec(prose.slice(i, i + 40))[0];
      const end = closingRun(prose, i + run.length, run.length);
      if (end < 0) { out += run; i += run.length; continue; }
      doc.spans.push({ text: prose.slice(i + run.length, end).replace(/\n/g, ' ').trim(), index: i + run.length });
      const whole = prose.slice(i, end + run.length);
      out += run + whole.slice(run.length, -run.length).replace(/[^\n]/g, 'x') + run;
      i += whole.length;
      continue;
    }
    if (char === '<' && prose.startsWith('<!--', i)) {
      const end = prose.indexOf('-->', i + 4);
      const stop = end < 0 ? prose.length : end + 3;
      doc.comments.push({ text: prose.slice(i + 4, end < 0 ? undefined : end).trim(), index: i, end: stop });
      out += blank(prose.slice(i, stop));
      i = stop;
      continue;
    }
    out += char;
    i++;
  }
  return out;
}

function closingRun(text, from, length) {
  const paragraphEnd = text.slice(from).search(/\n[ \t]*\n/);
  const limit = paragraphEnd < 0 ? text.length : from + paragraphEnd;
  for (let i = from; i < limit; i++) {
    if (text[i] !== '`') continue;
    let n = 1;
    while (text[i + n] === '`') n++;
    if (n === length) return i;
    i += n - 1;
  }
  return -1;
}

function findHeadings(doc) {
  const masked = doc.masked.split('\n');
  const found = [];
  masked.forEach((line, n) => {
    const raw = doc.lines[n];
    const prefix = /^(?:\s{0,3}>)*(?:\s*(?:[-*+]|\d+[.)])\s+(?=#))?\s{0,3}/.exec(line)[0].length;
    const atx = /^(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(line.slice(prefix));
    if (atx) {
      const start = prefix + atx[1].length;
      found.push({ text: plainText(raw.slice(start).replace(/[ \t]+#+[ \t]*$/, '').trim()), line: n + 1 });
    } else if (/^\s{0,3}(=+|-+)\s*$/.test(line) && n > 0 && masked[n - 1].trim() && !/^\s*(?:[-*+>|#]|\d+[.)])(?:\s|$)/.test(masked[n - 1])) {
      let first = n - 1;
      while (first > 0 && masked[first - 1].trim() && !/^\s*(?:[-*+>|#]|<)/.test(masked[first - 1])) first--;
      found.push({ text: plainText(doc.lines.slice(first, n).map((l) => l.trim()).join(' ')), line: n });
    }
  });
  for (const m of doc.masked.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const contentStart = m.index + m[0].indexOf('>') + 1;
    found.push({ text: plainText(doc.text.slice(contentStart, contentStart + m[2].length).trim()), line: positionOf(doc, m.index).line });
  }
  return found.sort((a, b) => a.line - b.line);
}

// The text a reader sees, which is what GitHub builds the anchor from.
export function plainText(markdown) {
  const code = [];
  return markdown
    .replace(/(`+)(.+?)\1(?!`)/g, (_, run, inner) => `\uE000${code.push(inner.trim()) - 1}\uE001`)
    .replace(/<!--.*?-->/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/!\[[^\]]*\]\[[^\]]*\]/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(?<![\p{L}\p{N}*])\*(?=\S)(.+?)(?<=\S)\*(?!\*)/gu, '$1')
    .replace(/(?<![\p{L}\p{N}_])_(?=\S)(.+?)(?<=\S)_(?![\p{L}\p{N}_])/gu, '$1')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/\\([!-/:-@[-`{-~])/g, '$1')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, '\u00A0')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10FFFF)))
    .replace(/&[a-z]+\d*;/gi, '') // other named entities are nearly always punctuation, which anchors drop
    .replace(/\uE000(\d+)\uE001/g, (_, n) => code[n]);
}

const normalizeLabel = (label) => label.trim().replace(/\s+/g, ' ').toLowerCase();

function findDefinitions(doc) {
  const definitions = new Map();
  for (const m of doc.masked.matchAll(/^[ >]{0,6}\[(?!\^)([^\]\n]+)\]:[ \t]*(?:<([^>\n]*)>|(\S+))/gm)) {
    const label = normalizeLabel(doc.text.slice(m.index + m[0].indexOf('[') + 1, m.index + m[0].indexOf(']:')));
    if (!definitions.has(label)) definitions.set(label, { url: m[2] ?? m[3], index: m.index + m[0].lastIndexOf(m[2] ?? m[3]) });
  }
  return definitions;
}

function openingBracket(text, close) {
  let depth = 0;
  for (let i = close; i >= 0; i--) {
    if (text[i] === ']') depth++;
    else if (text[i] === '[' && --depth === 0) return i;
    else if (text[i] === '\n' && /^[ \t]*\n/.test(text.slice(i + 1, i + 80))) return -1;
  }
  return -1;
}

function* markdownLinks(doc) {
  const { masked, text } = doc;
  for (let close = masked.indexOf(']('); close >= 0; close = masked.indexOf('](', close + 1)) {
    const open = openingBracket(masked, close);
    if (open < 0) continue;
    const target = destination(masked, close + 2);
    if (!target) continue;
    // Read from the original text: escapes were blanked in the masked copy.
    const url = text.slice(target.start, target.end).replace(/\\([!-/:-@[-`{-~])/g, '$1');
    yield { url, index: target.start, image: masked[open - 1] === '!' };
  }
}

function destination(text, from) {
  let i = from;
  while (/[ \t\n]/.test(text[i] ?? '')) i++;
  let start = i;
  let end;
  if (text[i] === '<') {
    start = i + 1;
    end = text.slice(start).search(/[>\n]/) + start;
    if (text[end] !== '>') return null;
    i = end + 1;
  } else {
    let depth = 0;
    for (; i < text.length && !/\s/.test(text[i]); i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')' && depth-- === 0) break;
    }
    end = i;
  }
  return /^\s*(?:"[^"]*"|'[^']*'|\([^)]*\))?\s*\)/.test(text.slice(i, i + 2000)) ? { start, end } : null;
}

function* referenceLinks(doc) {
  for (const [label, { url, index }] of doc.definitions) yield { url, index, image: false, label };
  for (const m of doc.masked.matchAll(/(?<![\p{L}\p{N}_\])`])(!?)\[([^[\]\n]+)\]\[([^[\]\n]*)\]/gu)) {
    const from = m.index + m[1].length + 1;
    const own = doc.text.slice(from, from + m[2].length);
    const label = normalizeLabel(m[3] ? doc.text.slice(from + m[2].length + 2, from + m[2].length + 2 + m[3].length) : own);
    if (!doc.definitions.has(label) && /^[\p{L}\p{N}]/u.test(label)) yield { undefinedLabel: label, index: m.index, image: Boolean(m[1]) };
  }
}

function* htmlLinks(doc) {
  for (const tag of doc.masked.matchAll(/<(a|img|source|video|audio)\b[^>]*>/gi)) {
    for (const m of tag[0].matchAll(/\s(href|src|srcset|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
      const value = (m[2] ?? m[3] ?? m[4]).replace(/&amp;/g, '&');
      const index = tag.index + m.index + 1;
      const urls = m[1].toLowerCase() === 'srcset' ? value.split(/,\s+/).map((part) => part.trim().split(/\s+/)[0]) : [value.trim()];
      for (const url of urls) if (url) yield { url, index, image: tag[1].toLowerCase() !== 'a' };
    }
  }
}

function* bareUrls(doc) {
  const defined = new Set([...doc.definitions.values()].map(({ index }) => index));
  for (const m of doc.masked.matchAll(/(?<!\]\(\s*<?|["'=\w/])(https?:\/\/[^\s<>"'`|]+)/g)) {
    if (defined.has(m.index)) continue;
    let url = m[1].replace(/[.,;:!?*_~]+$/, '');
    while (url.endsWith(')') && (url.match(/\(/g)?.length ?? 0) < url.match(/\)/g).length) url = url.slice(0, -1).replace(/[.,;:!?*_~]+$/, '');
    yield { url, index: m.index, image: false, bare: true };
  }
}

// GitHub: lower-case, keep letters, marks, digits, "_" and "-", turn each space into "-".
export function slugify(text) {
  return text.toLowerCase().replace(/[^\p{L}\p{M}\p{Nd}\p{Nl}\p{Pc}\- ]/gu, '').replace(/ /g, '-');
}

export function anchorsOf(doc) {
  const seen = new Map();
  const anchors = new Set();
  for (const { text } of doc.headings) {
    const base = slugify(text);
    let slug = base;
    while (seen.has(slug)) { seen.set(base, seen.get(base) + 1); slug = `${base}-${seen.get(base)}`; }
    seen.set(slug, 0);
    anchors.add(slug);
  }
  for (const m of doc.masked.matchAll(/<[a-z][^>]*?\s(?:id|name)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/gi)) anchors.add((m[1] ?? m[2] ?? m[3]).toLowerCase());
  return anchors;
}
