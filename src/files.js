import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

export const SKIPPED = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'vendor', 'fixtures', '__fixtures__', 'testdata', 'bower_components', 'target', 'out', '.next', '.venv', 'venv']);
const HIDDEN_BUT_USEFUL = new Set(['.github', '.claude', '.agents', '.cursor']);

export const toPosix = (path) => path.split(sep).join('/');

export function findMarkdown(directory) {
  return listFiles(directory).filter((path) => /\.(?:md|markdown)$/i.test(path)).map((path) => join(directory, path));
}

export function listFiles(directory) {
  const found = [];
  const walk = (current) => {
    let entries;
    try { entries = readdirSync(current, { withFileTypes: true }); } catch { return; }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (entry.isDirectory()) {
        if (SKIPPED.has(entry.name) || (entry.name.startsWith('.') && !HIDDEN_BUT_USEFUL.has(entry.name))) continue;
        walk(join(current, entry.name));
      } else if (entry.isFile()) found.push(toPosix(relative(directory, join(current, entry.name))));
    }
  };
  walk(directory);
  return found;
}

// The repository root: the nearest parent with .git, else the nearest one with a package manifest.
export function findRoot(file) {
  let manifest;
  for (let current = dirname(resolve(file)); ; current = dirname(current)) {
    if (existsSync(join(current, '.git'))) return current;
    if (!manifest && ['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod'].some((name) => existsSync(join(current, name)))) manifest = current;
    if (dirname(current) === current) return manifest ?? dirname(resolve(file));
  }
}

export class Repo {
  constructor(root) {
    this.root = resolve(root);
    this.directories = new Map();
    this.files = listFiles(this.root);
    this.packages = this.files.filter((path) => basename(path) === 'package.json').map((path) => ({ path, ...readJson(join(this.root, path)) }));
    this.package = this.packages.find(({ path }) => path === 'package.json');
    this.ignored = readIgnored(this.root);
  }

  // { kind: 'file' | 'directory' | 'missing' | 'case' | 'outside', actual }
  // Names are compared with the directory listing, because Windows and macOS would accept the wrong case that GitHub rejects.
  lookup(absolute) {
    const path = relative(this.root, absolute);
    if (path.startsWith('..') || resolve(this.root, path) !== resolve(absolute)) return { kind: 'outside' };
    let current = this.root;
    let wrongCase = false;
    for (const part of path.split(sep).filter(Boolean)) {
      const names = this.names(current);
      if (names.has(part)) current = join(current, part);
      else {
        const other = [...names].find((name) => name.toLowerCase() === part.toLowerCase());
        if (!other) return { kind: 'missing' };
        wrongCase = true;
        current = join(current, other);
      }
    }
    if (wrongCase) return { kind: 'case', actual: toPosix(relative(this.root, current)) };
    try { return { kind: statSync(current).isDirectory() ? 'directory' : 'file' }; } catch { return { kind: 'missing' }; }
  }

  names(directory) {
    if (!this.directories.has(directory)) {
      let names = [];
      try { names = readdirSync(directory); } catch { /* not a directory */ }
      this.directories.set(directory, new Set(names));
    }
    return this.directories.get(directory);
  }
}

function readJson(path) {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
    return value && typeof value === 'object' ? { json: value } : { json: {} };
  } catch { return { json: {} }; }
}

// Only plain names from .gitignore: enough to know that a path is generated.
function readIgnored(root) {
  try {
    return new Set(readFileSync(join(root, '.gitignore'), 'utf8').split(/\r?\n/).map((line) => line.trim().replace(/^\/|\/\*{0,2}$/g, '')).filter((line) => line && !/[*?[#!/]/.test(line)));
  } catch { return new Set(); }
}
