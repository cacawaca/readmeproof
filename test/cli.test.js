import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, checkUrls } from '../src/index.js';

const BIN = fileURLToPath(new URL('../bin/readmeproof.js', import.meta.url));
const temporary = [];
after(() => temporary.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function repo(files) {
  const dir = mkdtempSync(join(tmpdir(), 'readmeproof-'));
  temporary.push(dir);
  for (const [path, content] of Object.entries({ 'package.json': '{"name":"demo","version":"1.4.0"}', ...files })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}
async function findings(files, options, name = 'README.md') {
  const dir = repo(files);
  const result = await check([join(dir, name)], options);
  return result.findings.map(({ rule, target, line, message }) => ({ rule, target, line, message }));
}
const short = async (files, options, name) => (await findings(files, options, name)).map(({ rule, target }) => `${rule} ${target}`);
const run = (cwd, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8' });

test('links and images: missing, wrong case, encoded, folders, outside', async () => {
  const files = { 'docs/Guide.md': '# A', 'docs/мой файл.md': '# B', 'img/a.png': '' };
  assert.deepEqual(await short({ ...files, 'README.md': '[a](docs/Guide.md) [b](docs/%D0%BC%D0%BE%D0%B9%20%D1%84%D0%B0%D0%B9%D0%BB.md) [c](docs/) [d](/docs/Guide.md) [e](../../issues) [f](mailto:a@b.c) ![g](img/a.png?raw=true)' }), []);
  const bad = await findings({ ...files, 'README.md': '\r\n[a](docs/guide.md)\r\n[b](Guide.md) ![c](img/b.png)\r\n' });
  assert.deepEqual(bad.map(({ rule, line }) => [rule, line]), [['link', 2], ['link', 3], ['image', 3]]);
  assert.match(bad[0].message, /really named docs\/Guide\.md/);
  assert.match(bad[1].message, /did you mean docs\/Guide\.md/);
});

test('anchors: same file, other file, duplicates, Cyrillic, line numbers', async () => {
  const files = { 'docs/a.md': '# Setup\n## Setup\n## Настройка сервера\n', 'x.js': '1\n2\n' };
  assert.deepEqual(await short({ ...files, 'README.md': '# Top part\n[1](#top-part) [2](docs/a.md#setup-1) [3](docs/a.md#настройка-сервера) [4](docs/a.md#%D0%BD%D0%B0%D1%81%D1%82%D1%80%D0%BE%D0%B9%D0%BA%D0%B0-%D1%81%D0%B5%D1%80%D0%B2%D0%B5%D1%80%D0%B0) [5](x.js#L2) [6](#readme)' }), []);
  assert.deepEqual(await short({ ...files, 'README.md': '[1](#nope) [2](docs/a.md#setup-2) [3](x.js#L40)' }), ['anchor #nope', 'anchor #setup-2', 'anchor #L40']);
});

test('anchors that are missing on purpose are not reported', async () => {
  assert.deepEqual(await short({ 'README.md': '[noop](##)\n<!-- ALL-CONTRIBUTORS-LIST:START - x -->\n<a href="#content-ann">a</a>\n<!-- ALL-CONTRIBUTORS-LIST:END -->\n[START][:STEP]\n[x](#content-ann)' }), ['anchor #content-ann']);
});

test('absolute links to the own repository are checked offline', async () => {
  const pkg = '{"name":"demo","version":"1.0.0","repository":"github:me/demo"}';
  assert.deepEqual(await short({ 'package.json': pkg, 'README.md': '[a](https://github.com/me/demo/blob/main/gone.md) [b](https://github.com/me/demo/blob/main/package.json) [c](https://github.com/me/other/blob/main/gone.md) [d](https://github.com/me/demo/issues)' }), ['link gone.md']);
});

test('documentation routes outside a README are left alone', async () => {
  assert.deepEqual(await short({ 'docs/a.md': '[x](/guide) [y](./install) [z](gone.md)' }, {}, 'docs/a.md'), ['link gone.md']);
});

test('npm scripts', async () => {
  const pkg = '{"name":"demo","scripts":{"build":"x","test:unit":"y"}}';
  const files = { 'package.json': pkg, 'web/package.json': '{"scripts":{"dev":"z"}}' };
  const block = (code) => ({ ...files, 'README.md': `\`\`\`bash\n${code}\n\`\`\`\n` });
  for (const ok of ['npm run build', 'npm run test:unit -- --watch', 'cd web && npm run dev', 'npm --prefix web run dev', 'npm run -w web dev', '# npm run old', 'npm run <script>', 'npx create-thing app\ncd app\nnpm run serve', 'cd my-app\nnpm start']) assert.deepEqual(await short(block(ok)), [], ok);
  assert.deepEqual(await short(block('$ npm run biuld && npm test\npnpm run -s lint')), ['script biuld', 'script test', 'script lint']);
  assert.deepEqual(await short(block('git clone https://github.com/me/demo.git\ncd demo\nnpm run serve')), ['script serve']);
  assert.deepEqual(await short({ ...files, 'README.md': '```json\n{"scripts": {"lint": "eslint"}}\n```\n`npm run lint`, `npm run gone`, `npm run a; npm run b`' }), ['script gone']);
  assert.deepEqual(await short({ 'CHANGELOG.md': '```sh\nnpm run gone\n```' }, {}, 'CHANGELOG.md'), []);
});

test('paths in backticks: only when the folder exists and the text is about this repository', async () => {
  const files = { 'src/app.js': '', 'packages/x/lib/util.js': '', '.gitignore': 'logs/\n', '.github/a.md': '' };
  assert.deepEqual(await short({ ...files, 'README.md': 'See `src/app.js:12`, `lib/util.js`, `foo/bar.js`, `.github/copilot-instructions.md`, `src/gen`, `text/html`, `@me/x.js`.\n\nCreate `src/new.js` first.\n\nСоздайте `src/new.js`.' }), []);
  assert.deepEqual(await short({ ...files, 'README.md': 'The parser lives in `src/parser.js`.' }), ['path src/parser.js']);
});

test('versions', async () => {
  assert.deepEqual(await short({ 'README.md': '`npm i demo@1.4.0`, `demo@1`, `demo@latest`, `other@9.9.9`, `my-demo@3.0.0`, demo@0.9.0 and older\n\nVersion: 1.4.0\n\n{"demo": "^1.2.0"}' }), []);
  assert.deepEqual(await short({ 'README.md': '`npx demo@1.3.0`\n\n**Version:** 1.2.9\n\n```json\n{"demo": "^2.0.0"}\n```' }), ['version 1.3.0', 'version 1.2.9', 'version 2.0.0']);
});

test('options compared with the help text', async () => {
  const helpText = 'Usage: demo\n  --json\n  --[no-]color\n  --out-dir <dir>';
  const readme = (text) => ({ 'README.md': text });
  assert.deepEqual(await short(readme('`--json`, `--no-color`, `npm install --save-dev demo`, `git log --oneline`\n\n```sh\nnpx demo x --out-dir=a | grep --count x\nnpx demo -- --theirs\n```'), { helpText }), []);
  assert.deepEqual(await short(readme('`--jsn`\n\n```sh\n$ npx demo@1 --verbose\n```'), { helpText }), ['flag --jsn', 'flag --verbose']);
});

test('ignore comments and options', async () => {
  const text = '<!-- readmeproof: ignore -->\n[a](a.md)\n[b](b.md)\n\n[c](c.md) <!-- readmeproof: ignore link -->\n[d](d.md) <!-- readmeproof: ignore json -->\n\n<!-- readmeproof: ignore -->\n```json\n{\n\nx\n```\n[e](e.md)';
  assert.deepEqual(await short({ 'README.md': text }), ['link d.md', 'link e.md']);
  assert.deepEqual(await short({ 'README.md': text }, { ignore: ['e.md'] }), ['link d.md']);
  assert.deepEqual(await short({ 'README.md': `<!-- readmeproof: ignore-file -->\n${text}` }), []);
});

test('external links: only a clear "not there" is an error', async () => {
  const server = createServer((request, response) => {
    const code = { '/ok': 200, '/gone': 404, '/busy': 429, '/nohead': request.method === 'HEAD' ? 405 : 200 }[request.url];
    response.writeHead(code).end();
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const results = await checkUrls(['ok', 'gone', 'busy', 'nohead', 'ok'].map((path) => `${base}/${path}`));
  server.close();
  assert.deepEqual([...results.values()].map(({ state }) => state).sort(), ['broken', 'ok', 'ok', 'unknown']);
  const fetcher = async (url) => ({ ok: false, status: url.includes('gone') ? 404 : 503 });
  assert.deepEqual(await short({ 'README.md': '[a](https://a.io/gone) https://b.io/x http://localhost:3000 https://example.com/y' }, { online: true, fetcher }), ['url https://a.io/gone', 'url https://b.io/x']);
});

test('command line: exit codes, --json, --help-cmd', () => {
  const dir = repo({ 'README.md': '\uFEFF# Hi\r\n\r\n[a](gone.md)\r\n\r\n`src/x.js`\r\n', 'ok/README.md': '# Fine\n[x](#fine)\n', 'warn/README.md': '[a][b]\n', 'help.js': 'console.log("--json")', 'node_modules/x/README.md': '[a](no.md)' });
  assert.equal(run(dir).status, 1);
  assert.equal(JSON.parse(run(dir, '--json').stdout).files, 3);
  assert.equal(run(dir, 'ok').status, 0);
  assert.equal(run(dir, 'warn').status, 0);
  assert.equal(run(dir, 'warn', '--strict').status, 1);
  assert.equal(run(dir, '--skip', 'link', 'README.md').status, 0);
  assert.equal(run(dir, 'ok', '--help-cmd', `"${process.execPath}" help.js`).status, 0);
  assert.equal(run(dir, 'ok', '--help-cmd', `"${process.execPath}" -e 0`).status, 2);
  for (const args of [['--nope'], ['missing.md'], ['--only', 'nope']]) {
    const { status, stderr } = run(dir, ...args);
    assert.equal(status, 2);
    assert.doesNotMatch(stderr, /\n\s+at /);
  }
  assert.equal(run(dir, '--version').stdout.trim(), '0.1.0');
});
