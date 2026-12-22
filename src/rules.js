import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { SKIPPED } from './files.js';
import { checkJson, checkJsonBlock } from './json.js';
import { closest } from './text.js';

const SHELL = new Set(['', 'sh', 'bash', 'shell', 'zsh', 'console', 'shell-session', 'shellsession', 'terminal', 'powershell', 'ps1', 'cmd', 'bat', 'text', 'txt']);

export function jsonRule({ doc, report, checked }) {
  for (const block of doc.blocks) {
    const { lang, code, line } = block;
    if (!['json', 'jsonc', 'jsonl', 'ndjson'].includes(lang)) continue;
    checked.json++;
    const text = code.join('\n');
    if (lang === 'jsonl' || lang === 'ndjson') {
      code.forEach((row, n) => {
        const result = row.trim() ? checkJson(row) : { ok: true };
        if (!result.ok && !result.shortcut) report('json', 0, `invalid JSON: ${result.message}`, { line: line + n, column: result.position + 1 });
      });
      continue;
    }
    const result = checkJsonBlock(text, { comments: lang === 'jsonc' });
    if (result.ok || result.shortcut) continue;
    const before = text.slice(0, result.position).split('\n');
    report('json', 0, `${result.comment ? '' : 'invalid JSON: '}${result.message}`, { line: line + before.length - 1, column: before.at(-1).length + 1, severity: result.comment ? 'warning' : 'error' });
  }
}

const RUN = /(?:^|[\s;&|(])(npm|pnpm|yarn|bun)((?:\s+-{1,2}[\w-]+(?:=\S+|\s+(?!run\b)[^\s-]\S*)?)*)\s+(?:run|run-script)((?:\s+(?:(?:-w|--workspace|--prefix|--filter|-C|--dir)(?:=|\s+)\S+|-{1,2}[\w-]+(?:=\S+)?))*)\s+([^\s;&|)<>"']+)/g;
const SHORT = /(?:^|[\s;&|(])npm\s+(test|start)(?=$|[\s;&|)])/g;

export function scriptRule({ file, doc, repo, report, checked }) {
  if (!repo.packages.length) return;
  const known = new Set(repo.packages.flatMap(({ json }) => Object.keys(json.scripts ?? {})));
  // Scripts that the document itself tells the reader to add.
  for (const { code } of doc.blocks) for (const m of code.join('\n').matchAll(/"([\w:.-]+)"\s*:\s*"[^"]*"/g)) known.add(m[1]);
  const inspect = (text, place, severity) => {
    const names = [];
    for (const m of text.matchAll(RUN)) names.push({ tool: m[1], name: m[4], at: m.index });
    for (const m of text.matchAll(SHORT)) {
      if (m[1] === 'start' && existsSync(join(repo.root, 'server.js'))) continue;
      names.push({ tool: 'npm', name: m[1], at: m.index, short: true });
    }
    for (const { tool, name, at, short } of names) {
      if (!/^[\w][\w:.@/-]*$/.test(name) || /\.{2,}|\.$|^X+$/.test(name) || (tool === 'bun' && /[./]/.test(name))) continue;
      checked.scripts++;
      if (known.has(name)) continue;
      const guess = closest(name, known);
      report('script', 0, `\`npm ${short ? '' : 'run '}${name}\`: no package.json here has the script "${name}"${guess ? ` (did you mean "${guess}"?)` : ''}`, { ...place(at), target: name, severity });
    }
  };
  for (const block of doc.blocks) {
    if (!SHELL.has(block.lang) || leavesRepository(block.code, repo, file)) continue;
    block.code.forEach((row, n) => {
      if (/^\s*#/.test(row)) return;
      inspect(row.replace(/\s#\s.*$/, ''), (at) => ({ line: block.line + n, column: at + 1 }));
    });
  }
  // In running text a command may be just an example: a warning, and only for a plain "npm run X".
  for (const { text, index } of doc.spans) if (/^\w+ .*\brun/.test(text) && !/[;|&]/.test(text)) inspect(text, () => positionOfSpan(doc, index), 'warning');
}

// "npx create-app demo; cd demo; npm run dev" is about another project.
function leavesRepository(code, repo, file) {
  const text = code.join('\n');
  if (/\b(?:npx|npm|pnpm|yarn|bunx?)\s+(?:init|create|dlx\s+create|(?:-{1,2}\w+\s+)*create-)/.test(text)) return true;
  const cloned = [...text.matchAll(/git clone\s+(?:-\S+\s+(?:\d+\s+)?)*\S*?([\w.-]+?)(?:\.git)?(?:\s+([\w./-]+))?\s*(?=$|[&;\n])/gm)].map((m) => m[2] ?? m[1]);
  let current = repo.root;
  for (const [, target] of text.matchAll(/(?:^|[\s;&(])cd\s+([^\s;&|)]+)/g)) {
    if (cloned.includes(target)) continue;
    const next = resolve(current, target);
    if (!existsSync(next) && !existsSync(resolve(dirname(file), target))) return true;
    current = next;
  }
  return false;
}

const positionOfSpan = (doc, index) => {
  const before = doc.text.slice(0, index).split('\n');
  return { line: before.length, column: before.at(-1).length + 1 };
};

const EXTENSION = /\.(?:[cm]?[jt]sx?|json[c5l]?|ya?ml|toml|md|mdx|py|rb|go|rs|java|kt|cs|csproj|sln|c|cc|cpp|h|hpp|sh|ps1|bat|html?|css|scss|vue|svelte|sql|png|jpe?g|svg|gif|webp|txt|lock|proto|swift|php|lua|xml|ini|cfg|conf)$/i;
// "Create `src/app.js`" talks about the reader's project, not about this repository.
const READERS_FILE = /(?<![\p{L}])(?:creat\w*|add(?:s|ed|ing)?|generat\w*|writes?|written|produc\w*|your|e\.g\.|example|such as|like|would|созда\p{L}*|добав\p{L}*|сгенер\p{L}*|генер\p{L}*|пишет|запис\p{L}*|ваш\p{L}*|сво\p{L}*|например|вроде|пример\p{L}*)(?![\p{L}])/iu;

export function pathRule({ file, doc, repo, report, checked }) {
  for (const { text, index } of doc.spans) {
    const path = text.replace(/^\.\//, '').replace(/(?::\d+){1,2}$/, '');
    if (!/^[\p{L}\p{N}_.@-]+(?:\/[\p{L}\p{N}_.@-]+)+$/u.test(path) || !EXTENSION.test(path) || /^[@.]/.test(path) || path.includes('..')) continue; // ".github/x.md" usually explains a convention
    const parts = path.split('/');
    if (parts.some((part) => SKIPPED.has(part) || repo.ignored.has(part))) continue;
    const place = positionOfSpan(doc, index);
    // Without the folder there is no sign that the text means this repository.
    const bases = [repo.root, dirname(file)].filter((base) => repo.lookup(join(base, parts[0])).kind === 'directory');
    if (!bases.length) continue;
    checked.paths++;
    if (bases.some((base) => repo.lookup(join(base, path)).kind === 'file') || repo.files.some((known) => known.endsWith(`/${path}`))) continue;
    if (READERS_FILE.test(doc.masked.split('\n')[place.line - 1])) continue;
    const sameName = repo.files.filter((known) => known.endsWith(`/${parts.at(-1)}`));
    const guess = sameName.length === 1 ? sameName[0] : closest(path, repo.files);
    report('path', index, `\`${path}\` is not in the repository${guess ? ` (did you mean ${guess}?)` : ''}`, { target: path, severity: 'warning' });
  }
}

export function flagRule({ doc, repo, report, checked }, helpText) {
  const known = new Set([...helpText.matchAll(/(?<![\w-])--(?:\[no-\])?([a-zA-Z][\w-]*)/g)].map((m) => m[1]));
  if (/--\[no-\]/.test(helpText)) for (const m of helpText.matchAll(/--\[no-\]([\w-]+)/g)) known.add(`no-${m[1]}`);
  const { name, bin } = repo.package?.json ?? {};
  const names = new Set([...(typeof bin === 'object' && bin ? Object.keys(bin) : []), name?.replace(/^@[^/]+\//, '')].filter(Boolean));
  const inspect = (text, place) => {
    for (const m of text.matchAll(/(?<![\w-])--([a-zA-Z][\w-]*)/g)) {
      checked.flags++;
      const flag = m[1];
      if (known.has(flag) || (flag.startsWith('no-') && known.has(flag.slice(3)))) continue;
      const guess = closest(flag, known);
      report('flag', 0, `--${flag} is not in the --help text${guess ? ` (did you mean --${guess}?)` : ''}`, { ...place(m.index), target: `--${flag}` });
    }
  };
  // Only options that belong to this tool: `--flag` on its own, or the part of a command after the tool's name.
  const ownPart = (command) => {
    const words = [...command.matchAll(/[^\s;&|"']+/g)];
    const start = words.find((m, n) => names.has(m[0].split('/').at(-1).replace(/@[\w.^~-]+$/, '').replace(/\.[cm]?js$/, '')) && !/^(?:install|i|add|cd|clone)$/.test(words[n - 1]?.[0] ?? '') && !m[0].startsWith('-'));
    if (!start) return null;
    const from = start.index + start[0].length;
    const rest = command.slice(from);
    const end = rest.search(/\s--(?=\s|$)|\s[|;&]|\s#\s/);
    return { from, text: end < 0 ? rest : rest.slice(0, end) };
  };
  for (const { text, index } of doc.spans) {
    const at = positionOfSpan(doc, index);
    if (/^--[a-zA-Z]/.test(text)) inspect(text, () => at);
    else { const own = ownPart(text); if (own) inspect(own.text, () => at); }
  }
  for (const block of doc.blocks) {
    if (!SHELL.has(block.lang)) continue;
    block.code.forEach((row, n) => {
      const own = ownPart(row);
      if (own) inspect(own.text, (at) => ({ line: block.line + n, column: own.from + at + 1 }));
    });
  }
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

export function versionRule({ doc, repo, report, readme }) {
  const { name, version, repository } = repo.package?.json ?? {};
  if (!name || !/^\d+\.\d+\.\d+/.test(version ?? '')) return;
  const slug = /([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(typeof repository === 'string' ? repository : repository?.url ?? '')?.[1];
  const names = [name, slug].filter(Boolean).map(escape).join('|');
  const patterns = [
    new RegExp(`(?<![\\w@/-])(?:github:)?(?:${names})[@#](?<range>[v^~]*)(?<version>\\d+(?:\\.\\d+){0,2}(?:-[\\w.]+)?)(?![\\w.]*\\d)`, 'g'),
    new RegExp(`"${escape(name)}"\\s*:\\s*"(?<range>[\\^~]?)(?<version>\\d+\\.\\d+\\.\\d+(?:-[\\w.]+)?)"`, 'g'),
  ];
  const stated = /^[^\p{L}\n]*(?:(?:current|latest|текущая|последняя) )?(?:version|версия)[^\p{L}\d\n]{1,6}(?<range>v?)(?<version>\d+\.\d+\.\d+(?:-[\w.]+)?)\W*?$/gimu;
  const searches = [...patterns.map((pattern) => [doc.text, pattern]), ...(readme ? [[doc.masked, stated]] : [])];
  for (const [text, pattern] of searches) {
    for (const m of text.matchAll(pattern)) {
      const { range, version: written } = m.groups;
      if (agrees(written, range, version)) continue;
      const line = doc.text.slice(0, m.index).split('\n').length;
      if (/\b(?:since|before|until|prior|older|from|upgrad\w+|migrat\w+)\b|начиная|раньше|до версии/i.test(doc.lines[line - 1])) continue;
      report('version', m.index, `says ${written}, but package.json is at ${version}`, { target: written, severity: 'warning' });
    }
  }
}

function agrees(written, range, actual) {
  if (/[\^~]/.test(range)) {
    const [a, b] = [written, actual].map((v) => v.split('.').map(Number));
    return a[0] === b[0] && (range.includes('~') || a[0] === 0 ? a[1] === b[1] : true);
  }
  return actual === written || actual.startsWith(`${written}.`);
}
