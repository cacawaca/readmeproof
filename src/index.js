import { readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { Repo, findMarkdown, findRoot, toPosix } from './files.js';
import { anchorsOf, parseMarkdown, positionOf } from './markdown.js';
import { checkUrls, isPublicUrl } from './online.js';
import { flagRule, jsonRule, pathRule, scriptRule, versionRule } from './rules.js';
import { closest } from './text.js';

export { parseMarkdown, slugify, anchorsOf } from './markdown.js';
export { checkJson, checkJsonBlock } from './json.js';
export { checkUrls } from './online.js';
export { findMarkdown } from './files.js';

export const RULES = {
  link: 'link to a local file that does not exist, or whose name differs in upper/lower case',
  image: 'image file that does not exist',
  anchor: 'link to a heading that does not exist',
  script: '`npm run X` where no package.json has the script X',
  json: 'code block labelled json that does not parse',
  flag: 'CLI option that the --help text does not mention (needs --help-cmd)',
  url: 'external link that is gone (needs --online)',
  path: 'file path in backticks that is not in the repository',
  version: 'version number of this package that differs from package.json',
};

// Stale by nature: old paths, commands and versions are correct there.
const HISTORY = /^(?:change-?log|history|news|releases?|release-notes|migrat\w*|upgrad\w*)\b/i;

/**
 * Check Markdown files. Returns { files, checked, findings }.
 * helpText: output of the tool's --help, to compare documented options with.
 */
export async function check(files, { root, helpText, online = false, only, skip = [], ignore = [], fetcher } = {}) {
  const repos = new Map();
  const checked = { links: 0, anchors: 0, scripts: 0, json: 0, paths: 0, flags: 0, urls: 0 };
  const findings = [];
  const external = [];

  for (const file of files) {
    const repoRoot = resolve(root ?? findRoot(file));
    if (!repos.has(repoRoot)) repos.set(repoRoot, new Repo(repoRoot));
    const repo = repos.get(repoRoot);
    const doc = parseMarkdown(readFileSync(file, 'utf8'));
    const ignored = ignoredLines(doc);
    const report = (rule, index, message, extra = {}) => {
      const { line, column } = extra.line ? { line: extra.line, column: extra.column ?? 1 } : positionOf(doc, index);
      if ((only && !only.includes(rule)) || skip.includes(rule) || ignored(rule, line)) return;
      if (extra.target && ignore.some((text) => extra.target.includes(text))) return;
      findings.push({ file, line, column, rule, severity: extra.severity ?? 'error', message, ...(extra.target && { target: extra.target }) });
    };
    const context = { file: resolve(file), doc, repo, report, checked, readme: /^readme\b/i.test(basename(file)) };
    checkLinks(context, external);
    jsonRule(context);
    if (!HISTORY.test(basename(file))) {
      scriptRule(context);
      pathRule(context);
      versionRule(context);
      if (helpText !== undefined) flagRule(context, helpText);
    }
  }

  if (online) {
    const results = await checkUrls(external.map(({ url }) => url), { fetcher });
    checked.urls = results.size;
    for (const { url, report, index } of external) {
      const { state, detail } = results.get(url);
      if (state === 'broken') report('url', index, `${url} is gone (${detail})`, { target: url });
      else if (state === 'unknown') report('url', index, `${url} could not be checked (${detail})`, { target: url, severity: 'warning' });
    }
  }
  const order = new Map(files.map((file, n) => [file, n]));
  findings.sort((a, b) => order.get(a.file) - order.get(b.file) || a.line - b.line || a.column - b.column);
  return { files: files.length, checked, findings };
}

// <!-- readmeproof: ignore [rules] --> covers its own line and the block that follows; ignore-file covers everything.
function ignoredLines(doc) {
  const ranges = [];
  // The all-contributors bot links to anchors that never exist, on purpose.
  const [start, stop] = ['START', 'END'].map((word) => doc.comments.find(({ text }) => text.startsWith(`ALL-CONTRIBUTORS-LIST:${word}`)));
  if (start && stop) ranges.push({ from: positionOf(doc, start.index).line, to: positionOf(doc, stop.index).line, rules: ['anchor'] });
  for (const { text, index, end } of doc.comments) {
    const m = /^readmeproof:\s*(ignore-file|ignore)\b\s*([\w,\s-]*)$/.exec(text);
    if (!m) continue;
    const rules = m[2].split(/[\s,]+/).filter((rule) => rule in RULES);
    const from = positionOf(doc, index).line;
    let to = positionOf(doc, end).line;
    if (m[1] === 'ignore-file') { ranges.push({ from: 1, to: Infinity, rules }); continue; }
    const alone = !doc.lines[from - 1].replace(/<!--.*?(?:-->|$)/g, '').trim();
    if (alone) {
      let next = to;
      while (next < doc.lines.length && !doc.lines[next].trim()) next++;
      const block = doc.blocks.find(({ fence }) => fence === next + 1);
      if (block) to = block.end;
      else { while (next < doc.lines.length && doc.lines[next].trim()) next++; to = next; }
    }
    ranges.push({ from, to, rules });
  }
  return (rule, line) => ranges.some((range) => line >= range.from && line <= range.to && (!range.rules.length || range.rules.includes(rule)));
}

const decode = (text) => { try { return decodeURIComponent(text); } catch { return text; } };

function checkLinks({ file, doc, repo, report, checked, readme }, external) {
  const own = ownRepository(repo);
  for (const link of doc.links) {
    const { index, image } = link;
    if (link.undefinedLabel !== undefined) {
      report('link', index, `reference [${link.undefinedLabel}] is not defined, so the link shows up as plain text`, { target: link.undefinedLabel, severity: 'warning' });
      continue;
    }
    const url = link.url.trim();
    const local = own(url);
    if (!local && /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) {
      if (isPublicUrl(url)) external.push({ url: url.replace(/#.*$/, ''), report, index });
      continue;
    }
    if (link.bare && !local) continue;
    if (!url || /[{}]|\$\(|<%/.test(url)) continue; // template placeholders
    checkLocalLink({ file, doc, repo, report, checked, readme }, local ?? url, { index, image, fromRoot: Boolean(local) });
  }
}

function checkLocalLink({ file, doc, repo, report, checked, readme }, url, { index, image, fromRoot }) {
  const [, rawPath, , rawHash] = /^([^?#]*)(\?[^#]*)?(?:#(.*))?$/s.exec(url);
  const path = decode(rawPath);
  const rule = image ? 'image' : 'link';
  let target = file;
  if (path) {
    checked.links++;
    target = path.startsWith('/') || fromRoot ? join(repo.root, path) : resolve(dirname(file), path);
    const found = repo.lookup(target);
    if (found.kind === 'outside') return; // e.g. ../../issues, which GitHub resolves on its own pages
    if (found.kind === 'case') {
      report(rule, index, `${path} is really named ${found.actual}. It opens on Windows and macOS, but not on GitHub`, { target: path });
      return;
    }
    if (found.kind === 'missing') {
      // Documentation sites use routes ("/guide", "./setup") that are not files.
      if (!readme && !/\.\w+$/.test(path)) return;
      if (!readme && path.startsWith('/')) return;
      report(rule, index, `${path} does not exist${suggestFile(repo, target, file)}`, { target: path });
      return;
    }
    if (found.kind === 'directory') return;
  }
  if (rawHash === undefined || rawHash === '') return;
  checkAnchor({ file, doc, repo, report, checked }, target, decode(rawHash), index);
}

function checkAnchor({ file, doc, report, checked }, target, hash, index) {
  if (/^(?:readme|top|#)$|-ov-file$|^:~:/i.test(hash)) return;
  checked.anchors++;
  const same = target === file;
  if (!/\.(?:md|markdown)$/i.test(target)) {
    const line = /^L(\d+)/.exec(hash);
    if (!line) return;
    const total = readFileSync(target, 'utf8').split('\n').length;
    if (Number(line[1]) > total) report('anchor', index, `${basename(target)} has only ${total} lines, but the link points to line ${line[1]}`, { target: `#${hash}` });
    return;
  }
  const anchors = anchorsOf(same ? doc : parseMarkdown(readFileSync(target, 'utf8')));
  const strip = (text) => text.toLowerCase().replace(/\uFE0F/g, '');
  const names = [...anchors].map(strip);
  const wanted = strip(hash);
  if (names.includes(wanted) || /^L\d+/.test(hash)) return;
  const guess = closest(wanted, names);
  report('anchor', index, `no heading for #${hash} in ${same ? 'this file' : basename(target)}${guess ? ` (did you mean #${guess}?)` : ''}`, { target: `#${hash}` });
}

function suggestFile(repo, target, from) {
  const wanted = toPosix(relative(repo.root, target));
  const sameName = repo.files.filter((path) => basename(path).toLowerCase() === basename(wanted).toLowerCase());
  const guess = sameName.length === 1 ? sameName[0] : repo.files.includes(`${wanted}.md`) ? `${wanted}.md` : closest(wanted, repo.files);
  if (!guess) return '';
  const shown = toPosix(relative(dirname(from), join(repo.root, guess)));
  return ` (did you mean ${shown}?)`;
}

// Turns https://github.com/<this repo>/blob/main/<path> into a local path, so absolute links are checked offline too.
function ownRepository(repo) {
  const { repository } = repo.package?.json ?? {};
  const slug = /(?:github\.com[/:]|^github:|^)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(typeof repository === 'string' ? repository : repository?.url ?? '')?.[1];
  if (!slug) return () => null;
  const escaped = slug.replace(/[.]/g, '\\.');
  const pattern = new RegExp(`^https?://(?:github\\.com/${escaped}/(?:blob|tree|raw)|raw\\.githubusercontent\\.com/${escaped})/(?:refs/heads/)?(?:main|master|HEAD)/([^?#]+[^]*)$`, 'i');
  return (url) => pattern.exec(url)?.[1] ?? null;
}
