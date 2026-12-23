# readmeproof

![readmeproof: Checks that your README tells the truth](docs/cover.svg)

**Your README links to a file that was renamed, runs a script that no longer exists and shows JSON that does not parse. readmeproof finds it before a reader does.**

[Русская версия](README.ru.md)

```console
$ npx github:cacawaca/readmeproof
README.md
  3:9      error    link     docs/setup.md is really named docs/Setup.md. It opens on Windows and macOS, but not on GitHub
  3:37     error    anchor   no heading for #data-base in Setup.md (did you mean #database?)
  3:74     error    link     LICENSE does not exist
  6:13     warning  version  says 1.9.0, but package.json is at 2.1.0
  7:1      error    script   `npm run start:dev`: no package.json here has the script "start:dev"
  10:17    warning  path     `src/routes.js` is not in the repository
  15:37    error    json     invalid JSON: trailing comma

5 errors, 2 warnings in 2 files. Checked: 3 local links, 1 anchor, 1 npm script, 1 JSON block, 1 path.
```

Documentation goes stale quietly, and AI assistants make it worse: they write a confident README with paths and options that never existed. readmeproof compares the text with the repository. No dependencies, no network unless you ask, and commands found in Markdown are never executed.

## Usage

```bash
npx github:cacawaca/readmeproof                     # every .md file in the current folder
npx github:cacawaca/readmeproof README.md docs      # chosen files and folders
npx github:cacawaca/readmeproof --help-cmd "node cli.js --help"   # compare documented options with the real ones
npx github:cacawaca/readmeproof --online            # also request external links
```

Needs Node.js 20 or newer. Exit code 0 means no errors, 1 means errors (with `--strict`, warnings too), 2 means bad usage, so it can go straight into CI.

## What it checks

<!-- readmeproof: ignore path -->
| Rule | Finds | Level |
| :- | :- | :- |
| `link`, `image` | local file that does not exist, or differs in upper/lower case; undefined `[text][ref]` is a warning | error |
| `anchor` | `#heading` that is not in the target file, by GitHub's rules: duplicates, Cyrillic, emoji, HTML ids; also `file.js#L40` past the end | error |
| `script` | `npm run X` (pnpm, yarn, bun) that no package.json in the repository has; in running text only a warning | error |
| `json` | blocks labelled `json`, `jsonc`, `jsonl` that do not parse, with the exact place. `...` and `<your-key>` placeholders are allowed | error |
| `flag` | options missing from the output of `--help-cmd` | error |
| `url` | external link answering 404 or 410, or whose host is gone (`--online`) | error |
| `path` | `src/file.js` in backticks when the folder exists but the file does not | warning |
| `version` | `name@1.2.3`, `"name": "^1.2.3"` or `Version: 1.2.3` that disagrees with package.json | warning |

It understands the usual exceptions: `cd` into a project created by `npx create-...`, "create `src/app.js`" in a tutorial, links such as `../../issues`, and old commands in a changelog.

## Options

| Option | Effect |
| :- | :- |
| `--only link,anchor` / `--skip path` | choose rules |
| `--ignore <text>` | skip targets containing this text (repeatable) |
| `--help-cmd <command>` | run this command to learn the real options (repeatable, for subcommands) |
| `--root <folder>` | repository root, if it is not the nearest folder with `.git` or a manifest |
| `--strict`, `--json` | fail on warnings; machine-readable output |

`<!-- readmeproof: ignore -->` covers its own line, or the paragraph, table or code block under it. Add rule names to narrow it: `ignore path,json`. `ignore-file` covers the whole file.

From JavaScript:

```js
import { check } from 'readmeproof';
const { findings } = await check(['README.md']);
```

## Limits

- It checks that things exist, not that the explanation is right.
- `path` stays silent when the folder does not exist either, and for dot folders such as `.github/`: that text is usually about the reader's project.
- `yarn build` without `run` is not checked, because it may be an installed program.
- Anchors follow GitHub. GitLab and documentation sites build some of them differently.
- With `--online`, 403, 429, server errors and timeouts are warnings: many sites refuse robots.

The anchor rules were compared with GitHub's own rendering of 24 popular READMEs. They agreed on every heading that contains text.

**Related:** [lychee](https://github.com/lycheeverse/lychee) and [markdown-link-check](https://github.com/tcort/markdown-link-check) are better at checking many external links. readmeproof looks at what they do not: scripts, options, JSON, paths and versions.

<!-- family -->
## More tools

Small, no dependencies, one job each.

| | |
| :- | :- |
| **Saving tokens** | [bigreads](https://github.com/cacawaca/bigreads) · [cachebreak](https://github.com/cacawaca/cachebreak) · [codeskim](https://github.com/cacawaca/codeskim) · [ctxbill](https://github.com/cacawaca/ctxbill) · [jsonslim](https://github.com/cacawaca/jsonslim) · [schemabrief](https://github.com/cacawaca/schemabrief) · [abbench](https://github.com/cacawaca/abbench) |
| **Design** | [a11ypeek](https://github.com/cacawaca/a11ypeek) · [contrastfix](https://github.com/cacawaca/contrastfix) · [darkgap](https://github.com/cacawaca/darkgap) · [design-direction](https://github.com/cacawaca/design-direction) · [huekit](https://github.com/cacawaca/huekit) · [offgrid](https://github.com/cacawaca/offgrid) · [sloplook](https://github.com/cacawaca/sloplook) · [spriteproof](https://github.com/cacawaca/spriteproof) |
| **Safety** | [hiddenink](https://github.com/cacawaca/hiddenink) · [redactpipe](https://github.com/cacawaca/redactpipe) · [skillguard](https://github.com/cacawaca/skillguard) · [staylane](https://github.com/cacawaca/staylane) |
| **Code and agents** | [shiftbook](https://github.com/cacawaca/shiftbook) · [agentsync](https://github.com/cacawaca/agentsync) · [diffdesk](https://github.com/cacawaca/diffdesk) · [envgap](https://github.com/cacawaca/envgap) · [ghostimport](https://github.com/cacawaca/ghostimport) · [handoff](https://github.com/cacawaca/handoff) · [lazyscan](https://github.com/cacawaca/lazyscan) · [realapi](https://github.com/cacawaca/realapi) · [truexit](https://github.com/cacawaca/truexit) · [winwise](https://github.com/cacawaca/winwise) |
| **Building AI apps** | [anytoken](https://github.com/cacawaca/anytoken) · [fakellm](https://github.com/cacawaca/fakellm) · [jsonmend](https://github.com/cacawaca/jsonmend) · [mcpcheck](https://github.com/cacawaca/mcpcheck) · [mdchunk](https://github.com/cacawaca/mdchunk) · [minieval](https://github.com/cacawaca/minieval) · [sturdyfetch](https://github.com/cacawaca/sturdyfetch) |
| **Text and data** | [csvpeek](https://github.com/cacawaca/csvpeek) · [deslop](https://github.com/cacawaca/deslop) · [i18ngap](https://github.com/cacawaca/i18ngap) · [keepaccents](https://github.com/cacawaca/keepaccents) · [texttraps](https://github.com/cacawaca/texttraps) · [srtcheck](https://github.com/cacawaca/srtcheck) |
<!-- /family -->

## License

MIT
