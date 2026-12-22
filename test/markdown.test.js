import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchorsOf, parseMarkdown, slugify } from '../src/index.js';

const urls = (source) => parseMarkdown(source).links.map(({ url, undefinedLabel }) => url ?? `?${undefinedLabel}`);
const anchors = (source) => [...anchorsOf(parseMarkdown(source))];

test('slugs follow GitHub', () => {
  assert.equal(slugify("What's new in v2.0?"), 'whats-new-in-v20');
  assert.equal(slugify('A & B'), 'a--b');
  assert.equal(slugify('snake_case and kebab-case'), 'snake_case-and-kebab-case');
  assert.equal(slugify('Установка и запуск'), 'установка-и-запуск');
  assert.equal(slugify('Ёлка: №1 (тест)'), 'ёлка-1-тест');
  assert.equal(slugify('🚀 Getting started'), '-getting-started');
  assert.equal(slugify('日本語 ガイド'), '日本語-ガイド');
});

test('duplicate headings get numbers, also when the number is already taken', () => {
  assert.deepEqual(anchors('# Usage\n## Usage\n## Usage\n'), ['usage', 'usage-1', 'usage-2']);
  assert.deepEqual(anchors('# Foo\n# Foo 1\n# Foo\n'), ['foo', 'foo-1', 'foo-2']);
});

test('headings: markup is removed, code is kept, setext and HTML headings count', () => {
  assert.deepEqual(anchors('## The `--json` flag ##\n## [Link](x.md) and **bold**\n## <img src="a.png"> Logo\n'), ['the---json-flag', 'link-and-bold', '-logo']);
  assert.deepEqual(anchors('Big title\n=========\n\nSmaller\n---\n\n<h2 align="center">Demo page</h2>\n<a name="Custom"></a>\n'), ['big-title', 'smaller', 'demo-page', 'custom']);
  assert.deepEqual(anchors('# React &middot; A [![t](https://a.io/b.svg)][3] [![u](c.svg)](d)\n\n[3]: x\n'), ['react--a--']);
  assert.deepEqual(anchors('> ## Quoted\n'), ['quoted']);
});

test('not headings: comments in code, front matter, tables, rules, #hashtags', () => {
  assert.deepEqual(anchors('---\ntitle: x\n---\n\n```sh\n# install\n```\n\n    # indented code\n\n| a |\n| - |\n\n#hashtag\n\ntext\n\n---\n'), []);
});

test('links: nesting, titles, brackets, reference style, HTML', () => {
  assert.deepEqual(urls('[![img](a.png)](b.md "title") [x](<my file.md>) [w](a_(b).md)'), ['a.png', 'b.md', 'my file.md', 'a_(b).md']);
  assert.deepEqual(urls('[text][Ref One] [short][]\n\n[ref  one]: c.md\n'), ['c.md', '?short']);
  assert.deepEqual(urls('<a href="d.md">d</a> <img width=10 src=e.png>'), ['d.md', 'e.png']);
  assert.deepEqual(urls('see https://a.io/x_(y). And (https://b.io/z)'), ['https://a.io/x_(y)', 'https://b.io/z']);
});

test('not links: code, comments, escapes, array indexes, footnotes', () => {
  assert.deepEqual(urls('`[a](b.md)` and ``[`x`](c.md)``\n\n```\n[d](e.md)\n```\n\n<!-- [f](g.md) -->\n\\[h](i.md)\n'), []);
  assert.deepEqual(urls('matrix[i][j] and note[^1]\n\n[^1]: text\n'), []);
});

test('a deeply indented fence does not close the outer block', () => {
  assert.deepEqual(anchors('```help\n  --files\n          ```text\n          x\n          ```\n```\n\n## Caching\n'), ['caching']);
});

test('a fence inside a list item and a longer outer fence', () => {
  const doc = parseMarkdown('1. step\n\n   ```json\n   {"a": 1}\n   ```\n\n````md\n```json\nnope\n```\n````\n[x](y.md)\n');
  assert.deepEqual(doc.blocks.map(({ lang, code }) => [lang, code.join('|')]), [['json', '{"a": 1}'], ['md', '```json|nope|```']]);
  assert.deepEqual(doc.links.map(({ url }) => url), ['y.md']);
});
