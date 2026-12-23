# readmeproof

![readmeproof: проверяет, не врёт ли README](docs/cover.svg)

**README ссылается на переименованный файл, запускает скрипт, которого уже нет, и показывает JSON, который не парсится. readmeproof найдёт это раньше читателя.**

[English version](README.md)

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

Документация устаревает незаметно, а с ИИ-ассистентами ещё быстрее: они уверенно пишут README с путями и опциями, которых никогда не было. readmeproof сверяет текст с репозиторием. Зависимостей нет, в сеть он без просьбы не ходит, команды из Markdown не выполняет.

## Запуск

```bash
npx github:cacawaca/readmeproof                     # все .md в текущей папке
npx github:cacawaca/readmeproof README.md docs      # выбранные файлы и папки
npx github:cacawaca/readmeproof --help-cmd "node cli.js --help"   # сверить опции с настоящей справкой
npx github:cacawaca/readmeproof --online            # проверить и внешние ссылки
```

Нужен Node.js 20 или новее. Код 0: ошибок нет. Код 1: ошибки есть (с `--strict` считаются и предупреждения). Код 2: неверный вызов. Можно сразу ставить в CI.

## Что проверяется

<!-- readmeproof: ignore path -->
| Правило | Что находит | Уровень |
| :- | :- | :- |
| `link`, `image` | локального файла нет или он отличается регистром букв; неизвестная метка `[текст][метка]` даёт предупреждение | ошибка |
| `anchor` | `#заголовок`, которого нет в файле, по правилам GitHub: повторы, кириллица, эмодзи, HTML id; а также `file.js#L40` за концом файла | ошибка |
| `script` | `npm run X` (pnpm, yarn, bun), которого нет ни в одном package.json; в обычном тексте только предупреждение | ошибка |
| `json` | блоки `json`, `jsonc`, `jsonl`, которые не парсятся, с точным местом. Заглушки `...` и `<your-key>` разрешены | ошибка |
| `flag` | опции, которых нет в выводе `--help-cmd` | ошибка |
| `url` | внешняя ссылка отвечает 404 или 410 либо домена больше нет (`--online`) | ошибка |
| `path` | `src/file.js` в обратных кавычках: папка есть, а файла нет | предупреждение |
| `version` | `name@1.2.3`, `"name": "^1.2.3"` или `Версия: 1.2.3` расходится с package.json | предупреждение |

Обычные исключения учтены: `cd` в проект, созданный через `npx create-...`, «создайте `src/app.js`» в инструкции, ссылки вида `../../issues`, старые команды в changelog.

## Опции

| Опция | Что делает |
| :- | :- |
| `--only link,anchor` / `--skip path` | выбрать правила |
| `--ignore <текст>` | пропускать цели, где есть этот текст (можно повторять) |
| `--help-cmd <команда>` | запустить команду и взять список опций из её вывода (можно повторять для подкоманд) |
| `--root <папка>` | корень репозитория, если это не ближайшая папка с `.git` или манифестом |
| `--strict`, `--json` | считать предупреждения ошибками; вывод для программ |

`<!-- readmeproof: ignore -->` действует на свою строку либо на абзац, таблицу или блок кода под ним. Можно назвать правила: `ignore path,json`. `ignore-file` отключает проверку всего файла.

## Ограничения

- Проверяется, что вещи существуют, а не то, что объяснение верное.
- Если нет и самой папки или речь о папке с точкой вроде `.github/`, `path` молчит: обычно такой текст про проект читателя.
- `yarn build` без `run` не проверяется: это может быть установленная программа.
- Якоря считаются как на GitHub. GitLab и сайты документации строят часть из них иначе.
- С `--online` ответы 403, 429, ошибки сервера и таймауты дают предупреждения: многие сайты не пускают роботов.

Правила якорей сверены с тем, как сам GitHub отображает 24 популярных README: совпали все заголовки, в которых есть текст.

**Похожие инструменты:** [lychee](https://github.com/lycheeverse/lychee) и [markdown-link-check](https://github.com/tcort/markdown-link-check) лучше справятся с большим числом внешних ссылок. readmeproof смотрит на то, чего они не проверяют: скрипты, опции, JSON, пути и версии.

<!-- family -->
## Другие инструменты

Маленькие, без зависимостей, каждый делает одно дело.

| | |
| :- | :- |
| **Экономия токенов** | [bigreads](https://github.com/cacawaca/bigreads) · [cachebreak](https://github.com/cacawaca/cachebreak) · [codeskim](https://github.com/cacawaca/codeskim) · [ctxbill](https://github.com/cacawaca/ctxbill) · [jsonslim](https://github.com/cacawaca/jsonslim) · [schemabrief](https://github.com/cacawaca/schemabrief) · [abbench](https://github.com/cacawaca/abbench) |
| **Дизайн** | [a11ypeek](https://github.com/cacawaca/a11ypeek) · [contrastfix](https://github.com/cacawaca/contrastfix) · [darkgap](https://github.com/cacawaca/darkgap) · [design-direction](https://github.com/cacawaca/design-direction) · [huekit](https://github.com/cacawaca/huekit) · [offgrid](https://github.com/cacawaca/offgrid) · [sloplook](https://github.com/cacawaca/sloplook) · [spriteproof](https://github.com/cacawaca/spriteproof) |
| **Безопасность** | [hiddenink](https://github.com/cacawaca/hiddenink) · [redactpipe](https://github.com/cacawaca/redactpipe) · [skillguard](https://github.com/cacawaca/skillguard) · [staylane](https://github.com/cacawaca/staylane) |
| **Код и агенты** | [shiftbook](https://github.com/cacawaca/shiftbook) · [agentsync](https://github.com/cacawaca/agentsync) · [diffdesk](https://github.com/cacawaca/diffdesk) · [envgap](https://github.com/cacawaca/envgap) · [ghostimport](https://github.com/cacawaca/ghostimport) · [handoff](https://github.com/cacawaca/handoff) · [lazyscan](https://github.com/cacawaca/lazyscan) · [realapi](https://github.com/cacawaca/realapi) · [truexit](https://github.com/cacawaca/truexit) · [winwise](https://github.com/cacawaca/winwise) |
| **Разработка ИИ-приложений** | [anytoken](https://github.com/cacawaca/anytoken) · [fakellm](https://github.com/cacawaca/fakellm) · [jsonmend](https://github.com/cacawaca/jsonmend) · [mcpcheck](https://github.com/cacawaca/mcpcheck) · [mdchunk](https://github.com/cacawaca/mdchunk) · [minieval](https://github.com/cacawaca/minieval) · [sturdyfetch](https://github.com/cacawaca/sturdyfetch) |
| **Тексты и данные** | [csvpeek](https://github.com/cacawaca/csvpeek) · [deslop](https://github.com/cacawaca/deslop) · [i18ngap](https://github.com/cacawaca/i18ngap) · [keepaccents](https://github.com/cacawaca/keepaccents) · [texttraps](https://github.com/cacawaca/texttraps) · [srtcheck](https://github.com/cacawaca/srtcheck) |
<!-- /family -->

Лицензия: MIT
