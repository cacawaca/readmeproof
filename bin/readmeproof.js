#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { relative } from 'node:path';
import { parseArgs } from 'node:util';
import { RULES, check, findMarkdown } from '../src/index.js';

const USAGE = `readmeproof - check that a README and docs match the repository

Usage:
  readmeproof [file or folder ...]     default: every .md file in the current folder

Options:
  --help-cmd <command>  run this command and compare the options documented in the
                        README with its output, e.g. --help-cmd "node cli.js --help"
                        (repeatable, for subcommands)
  --online              also request external links (HEAD, then GET; 4 at a time)
  --only <rules>        run only these rules (comma separated)
  --skip <rules>        skip these rules
  --ignore <text>       skip targets that contain this text (repeatable)
  --root <folder>       repository root (default: nearest folder with .git or a manifest)
  --strict              exit 1 on warnings too
  --json                machine-readable output
  --version, --help

Rules:
${Object.entries(RULES).map(([name, text]) => `  ${name.padEnd(9)}${text}`).join('\n')}

Ignore in Markdown: <!-- readmeproof: ignore --> covers its line, or the block below
when it stands alone. "ignore path,json" limits it to rules; "ignore-file" covers the file.

Commands found in Markdown are never executed.
Exit codes: 0 no errors, 1 errors found, 2 bad usage or unreadable input.
`;

class UsageError extends Error {}

function options() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        'help-cmd': { type: 'string', multiple: true, default: [] }, online: { type: 'boolean' }, only: { type: 'string' }, skip: { type: 'string', default: '' },
        ignore: { type: 'string', multiple: true, default: [] }, root: { type: 'string' }, strict: { type: 'boolean' }, json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (error) { throw new UsageError(`${error.message}\n\n${USAGE}`); }
}

function ruleList(text) {
  const rules = text.split(',').map((rule) => rule.trim()).filter(Boolean);
  const unknown = rules.find((rule) => !(rule in RULES));
  if (unknown) throw new UsageError(`Unknown rule "${unknown}". Rules: ${Object.keys(RULES).join(', ')}`);
  return rules;
}

function collect(paths) {
  const files = new Set();
  for (const path of paths) {
    let stat;
    try { stat = statSync(path); } catch { throw new UsageError(`Cannot read ${path}: no such file or folder`); }
    for (const file of stat.isDirectory() ? findMarkdown(path) : [path]) files.add(file);
  }
  if (!files.size) throw new UsageError('No Markdown files found.');
  return [...files];
}

function helpOutput(commands) {
  if (!commands.length) return undefined;
  return commands.map((command) => {
    const { stdout, stderr, error } = spawnSync(command, { shell: true, encoding: 'utf8', timeout: 30_000 });
    const text = `${stdout ?? ''}\n${stderr ?? ''}`;
    if (error || !/(?<![\w-])--[a-z]/i.test(text)) throw new UsageError(`--help-cmd "${command}" printed no options${error ? ` (${error.message})` : ''}`);
    return text;
  }).join('\n');
}

const shown = (file) => { const path = relative('.', file); return path.startsWith('..') ? file : path; };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function print({ files, checked, findings }) {
  let current;
  for (const { file, line, column, rule, severity, message } of findings) {
    if (file !== current) { console.log(`${current ? '\n' : ''}${shown(file)}`); current = file; }
    console.log(`  ${`${line}:${column}`.padEnd(8)} ${severity.padEnd(8)} ${rule.padEnd(8)} ${message}`);
  }
  const errors = findings.filter(({ severity }) => severity === 'error').length;
  const did = [[checked.links, 'local link'], [checked.anchors, 'anchor'], [checked.scripts, 'npm script'], [checked.json, 'JSON block'], [checked.paths, 'path'], [checked.flags, 'option'], [checked.urls, 'external link']]
    .filter(([n]) => n).map(([n, word]) => plural(n, word));
  console.log(`${findings.length ? '\n' : ''}${findings.length ? `${plural(errors, 'error')}, ${plural(findings.length - errors, 'warning')}` : 'No problems found'} in ${plural(files, 'file')}. Checked: ${did.join(', ') || 'nothing (no local links, scripts or JSON)'}.`);
}

async function main() {
  const { values, positionals } = options();
  if (values.help) { process.stdout.write(USAGE); return 0; }
  if (values.version) { console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version); return 0; }
  const files = collect(positionals.length ? positionals : ['.']);
  const result = await check(files, {
    root: values.root, online: values.online, ignore: values.ignore, helpText: helpOutput(values['help-cmd']),
    only: values.only === undefined ? undefined : ruleList(values.only), skip: ruleList(values.skip),
  });
  if (values.json) console.log(JSON.stringify(result, null, 2)); else print(result);
  return result.findings.some(({ severity }) => severity === 'error' || values.strict) ? 1 : 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof UsageError ? error.message : `readmeproof: ${error.message}`);
  process.exitCode = 2;
}
