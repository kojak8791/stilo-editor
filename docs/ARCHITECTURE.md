# Stilo — Architecture

How Stilo is built and why: the technical contract of the library. A change that affects it
updates this document in the same change; a decision that matters beyond one change also gets an
ADR (`docs/decisions/`). How to use the library is in [API.md](API.md) and, with React, Vue and
Svelte, in the guides of [`frameworks/`](frameworks/); the default UI in [UI.md](UI.md), the
working rules in [AGENTS.md](../AGENTS.md).

---

## 1. Stack

| Area | Choice |
|---|---|
| Language | TypeScript, `strict` mode, ESM only |
| Editor engine | ProseMirror (`prosemirror-*` packages) |
| Sanitization | DOMPurify |
| Icons (UI only) | `lucide` |
| Popover positioning (UI only) | `@floating-ui/dom` ([ADR 0002](decisions/0002-floating-ui.md)) |
| Text search | `prosemirror-search`, its `SearchQuery` only ([ADR 0004](decisions/0004-find-and-replace.md)) |
| Build | Vite (library mode) + `tsc` for `.d.ts` |
| Unit tests | Vitest + jsdom |
| E2E & benchmarks | Playwright (`@playwright/test`), Chromium / Firefox / WebKit |
| Lint & format | Biome |
| Package manager | npm (lockfile committed). A move to pnpm is possible later via ADR |
| Node | ≥ 22 (development uses Node 24) |

### 1.1 Dependencies (closed list)

Runtime `dependencies`:

```
prosemirror-model  prosemirror-state  prosemirror-view  prosemirror-transform
prosemirror-commands  prosemirror-keymap  prosemirror-history  prosemirror-inputrules
prosemirror-schema-list  prosemirror-tables  prosemirror-dropcursor  prosemirror-gapcursor
prosemirror-search  dompurify  lucide  @floating-ui/dom
```

`devDependencies`:

```
typescript  vite  vitest  jsdom  @playwright/test  @biomejs/biome  @types/node
react  react-dom  @types/react  @types/react-dom  vue  svelte  @sveltejs/vite-plugin-svelte
```

`peerDependencies`, all optional: `react` (`^18 || ^19`), `vue` (`^3.4`) and `svelte`
(`^4 || ^5`), for the wrappers
([ADR 0006](decisions/0006-framework-wrappers.md)).

Exact versions are pinned by `package-lock.json`. **Adding, removing or upgrading a dependency
requires a decision** (ADR); never run `npm install <pkg>` as a side effect of other work.

ProseMirror packages are regular `dependencies` (not peer). If wrappers or third-party extensions
later need shared instances, we will re-export them from `stilo-editor/pm/*` (ADR when needed).

---

## 2. Package & build outputs

Single npm package `stilo-editor` with subpath exports:

| Import | Content |
|---|---|
| `stilo-editor` | Core: `Editor`, `defineExtension`, all extensions, `defaultExtensions`, types |
| `stilo-editor/ui` | Default UI: toolbar, menus, dialogs, i18n |
| `stilo-editor/react` | React wrapper: `StiloEditor`, `useStiloEditor` |
| `stilo-editor/vue` | Vue wrapper: `StiloEditor`, `useStiloEditor` |
| `stilo-editor/svelte` | Svelte 5 wrapper: `StiloEditor` (a `.svelte` component), `stiloEditor`, `stiloEditorWithUI` |
| `stilo-editor/svelte/action` | Svelte 4 and 5: the actions `stiloEditor`, `stiloEditorWithUI` |
| `stilo-editor/content.css` | Content styles only (includes ProseMirror and prosemirror-tables base CSS) — for headless use |
| `stilo-editor/ui.css` | Default UI styles only |
| `stilo-editor/style.css` | `content.css` + `ui.css` |

Build output in `dist/` (never committed): `index.js`, `ui.js`, `react.js`, `vue.js`,
`svelte/index.js`, `svelte/action.js`, `svelte/stilo-editor.svelte` (copied as source, with its
`.d.ts`), `*.d.ts`, `content.css`, `ui.css`, `style.css`.
`package.json` has `"type": "module"`, `"sideEffects": ["**/*.css"]`.

Framework wrappers (React, Vue, Svelte) are subpath exports of the same package, with
the framework as an optional peer dependency kept out of the build
([ADR 0006](decisions/0006-framework-wrappers.md)). Each one offers a primitive that creates the
editor in an element of the component and a ready component with the default UI; the content is
not controlled (read once at creation). In Svelte both levels are also actions, for Svelte 4.

### 2.1 npm scripts

| Script | Command | Purpose |
|---|---|---|
| `dev` | `vite` | Demo page with hot reload (`demo/`); benchmark page at `/bench/` |
| `site` | `vite -c vite.site.config.ts` | Public site with hot reload (`site/`) |
| `build:site` | `vite build -c vite.site.config.ts` | Public site build in `dist-site/` (published by `.github/workflows/pages.yml`) |
| `build` | `vite build && tsc -p tsconfig.build.json` | Library build + declarations |
| `typecheck` | `tsc --noEmit` | Type checking |
| `lint` | `biome check .` | Lint + format check |
| `format` | `biome check --write .` | Auto-fix lint/format |
| `test` | `vitest run` | Unit tests |
| `test:watch` | `vitest` | Unit tests, watch mode |
| `test:e2e` | `playwright test` | E2E tests |
| `bench` | `playwright test -c playwright.bench.config.ts` | Performance benchmarks |
| `size` | `npm run build && node scripts/size.mjs` | Bundle size of typical apps, tree-shaking check |
| `check` | `npm run typecheck && npm run lint && npm run test` | **Quality gate** |
| `prepublishOnly` | `npm run check && npm run build` | Run by `npm publish`: never publish an old or failing build |

`.github/workflows/ci.yml` runs `check` and `size` at every push and pull request.
`.github/workflows/latest-deps.yml` runs `check` every Monday (and on demand) after `npm update`
of the `dependencies` and of React, Vue and Svelte: the newest versions that our ranges allow,
which a new install of `stilo-editor` gets. Nothing is committed. A failure shows an upstream
release that changed something before our next release; the ranges stay `^` (exact pins would
put a second copy of ProseMirror in apps and delay security fixes of DOMPurify).

### 2.2 Headless-first dependency rules

The default UI is a convenience, not a requirement: using only the core and building a custom UI
is a first-class scenario. Allowed import directions:

```
src/react/       ──► src/index.ts, src/ui/index.ts, react
src/vue/         ──► src/index.ts, src/ui/index.ts, vue
src/svelte/      ──► src/index.ts, src/ui/index.ts, svelte (types only)
src/ui/          ──► src/index.ts (public core API only)
src/extensions/  ──► src/core/
src/core/        ──► (ProseMirror, DOMPurify only)
```

- `src/core/` and `src/extensions/` **never** import from `src/ui/`, `lucide` or `@floating-ui/dom`.
- `src/ui/` imports the core **only** through `src/index.ts`, never from `src/core/**` or
  `src/extensions/**` directly.
- A framework wrapper (`src/react/`, `src/vue/`, `src/svelte/`) imports its framework and the
  public APIs only (`src/index.ts`, `src/ui/index.ts`); nothing else imports a framework.
- Everything a UI needs (command execution, `.can()`, `isActive()`, events, node attributes of the
  selection) must be available in the public core API. If our UI needs something that is not
  public, the core API is extended — the UI never takes a shortcut.
- These rules are enforced by `tests/architecture.test.ts` (scans import statements), part of
  `npm run check`.

---

## 3. File layout

```
stilo-editor/
├── AGENTS.md                     Rules for contributors and coding agents
├── README.md
├── CHANGELOG.md                  Changes of every release, for users
├── CONTRIBUTING.md               How to report bugs and propose changes
├── SECURITY.md                   Private vulnerability reports
├── LICENSE                       MIT
├── .github/ISSUE_TEMPLATE/       Issue forms: bug report, feature request
├── .github/workflows/            CI (check, size, weekly latest deps) and the GitHub Pages site
├── package.json / package-lock.json
├── tsconfig.json                 Dev/typecheck config (src, tests, demo, bench)
├── tsconfig.build.json           Declarations for src/ only
├── vite.config.ts                Library build + demo dev server
├── vitest.config.ts
├── playwright.config.ts          E2E
├── playwright.bench.config.ts    Benchmarks
├── biome.json
├── assets/                     Logo, symbol, favicon, README screenshots; source/ shapes
├── docs/
│   ├── VISION.md  SPEC.md  ARCHITECTURE.md  UI.md  PERFORMANCE.md  BACKLOG.md
│   ├── API.md                    API reference for applications (users of the package)
│   ├── FEATURES.md               Every feature, shortcut and Markdown shortcut, for users
│   ├── frameworks/               User guides of the wrappers: react.md, vue.md, svelte.md
│   ├── decisions/                ADRs: NNNN-short-title.md
│   └── guides/                   How-to guides: ProseMirror positions, testing
├── src/
│   ├── index.ts                  Public API of the core (re-exports only)
│   ├── core/
│   │   ├── editor.ts             Editor class
│   │   ├── extension.ts          defineExtension + extension types
│   │   ├── extension-manager.ts  Builds schema, plugins, keymaps, input rules, commands
│   │   ├── events.ts             Typed event emitter
│   │   ├── types.ts              Shared public types (Commands interface, events, options)
│   │   ├── errors.ts             StiloError
│   │   ├── drop.ts               Drag-and-drop move cleanup (§8.2)
│   │   ├── helpers/              Pure helpers (isMarkActive, findParentNode, ...)
│   │   └── html/
│   │       ├── sanitize.ts       DOMPurify instance + config + hooks
│   │       ├── css.ts            CSS allowlist, parse/normalize/build style strings
│   │       ├── parse.ts          HTML string -> ProseMirror doc
│   │       ├── serialize.ts      ProseMirror doc -> HTML string
│   │       └── paste/            Paste cleanup: Word, Google Docs, table widths
│   ├── extensions/
│   │   ├── index.ts              Re-exports all extensions
│   │   ├── default-extensions/   defaultExtensions() bundle
│   │   ├── document/  text/  paragraph/  heading/  blockquote/  ...
│   │   └── <name>/
│   │       ├── index.ts          export const <Name> = defineExtension({...})
│   │       ├── <name>.test.ts    Unit tests (colocated)
│   │       └── ...               Optional: commands.ts, plugin.ts, node-view.ts
│   ├── ui/
│   │   ├── index.ts              Public API of the UI
│   │   ├── toolbar/  menus/  dialogs/  components/
│   │   └── i18n/                 en.ts, it.ts, types.ts
│   ├── react/                    React wrapper: index.ts, stilo-editor.ts, use-stilo-editor.ts
│   ├── vue/                      Vue wrapper: the same files
│   ├── svelte/                   Svelte wrapper: index.ts, action.ts (entries), editor-action.ts,
│   │                             editor-with-ui-action.ts, stilo-editor.svelte (+ .svelte.d.ts)
│   └── styles/
│       ├── index.css             Entry: imports the files below
│       ├── content.css           Editable content defaults (scoped to .stilo-content)
│       └── ui.css                UI styles
├── demo/
│   ├── index.html, main.ts       Demo page (`/demo/`)
│   ├── react/                    The same with the React component (`/demo/react/`)
│   ├── vue/                      The same with the Vue component (`/demo/vue/`)
│   └── svelte/                   The same with the Svelte component (`/demo/svelte/`)
├── site/                         Public site on GitHub Pages (`npm run site`)
│   ├── *.html, *.ts              Home, Performance, Paste, Headless; `common.ts` shared setup
│   ├── partials/                 head, header, footer, inserted by `vite.site.config.ts`
│   └── fonts/                    Self-hosted woff2 subsets with their OFL licenses
├── tests/
│   ├── helpers/                  createTestEditor, selection markers, fixtures loader, React render, Vue mount, Svelte render
│   ├── fixtures/                 html/ (word, gdocs, ...), xss/
│   └── e2e/                      *.spec.ts (Playwright)
├── scripts/
│   └── size.mjs                  Bundle size report (`npm run size`)
└── bench/
    ├── index.html, main.ts       Benchmark page (`/bench/`): panel of bulk operations, editor
    ├── api.ts                    `window.__stilo`: benchmark API, timing in phases
    ├── generators/               Benchmark document generators
    ├── *.bench.ts                Playwright benchmarks
    └── results/                  JSON output (git-ignored except baseline.json)
```

---

## 4. Conventions

### 4.1 Naming

| Thing | Convention | Example |
|---|---|---|
| Files and folders | kebab-case | `bullet-list/index.ts`, `move-block.ts` |
| Extension factory (exported const) | PascalCase | `BulletList` |
| Extension `name` | camelCase, equal to its main node/mark | `bulletList` |
| Node / mark names | camelCase | `listItem`, `tableHeader`, `textStyle` |
| Commands | camelCase verb | `toggleBold`, `setHeading`, `moveBlockUp` |
| Extension sets (function returning extensions) | camelCase | `defaultExtensions` |
| Events | lowercase | `input`, `selectionchange` |
| Types / interfaces | PascalCase | `EditorOptions` |
| CSS classes | `stilo-` prefix, BEM | `stilo-toolbar__button--active` |
| CSS custom properties | `--stilo-` prefix | `--stilo-toolbar-bg` |
| i18n keys | dot.case | `toolbar.bold` |

Public API names use the web platform term when one exists (`getHTML`, `select`, `input`),
otherwise they describe what the thing does.

### 4.2 Code rules

The coding and formatting rules are in [AGENTS.md](../AGENTS.md) §0 and §3. Three of them come
from the architecture:

- No DOM access at module top level: the core must be importable in Node.
- No global mutable state: everything lives in the `Editor` instance, plugin state or closures,
  so several editors share a page and collaboration stays possible (§12).
- Errors are `StiloError` (`src/core/errors.ts`), messages prefixed by their context.

---

## 5. Editor

The `Editor` class (`src/core/editor.ts`) holds one ProseMirror `EditorView` and the state built
from the extensions (§6). Its members are listed in [API.md](API.md) §2; this section explains
the design behind them.

- **HTML is the format** (D-02): `getHTML()` / `setHTML()` follow §7 and §8. `getJSON()` is
  ProseMirror's `doc.toJSON()`, for applications that want it.
- **Commands** run against the current state: `editor.commands.x(...args)` is
  `factory(...args)(state, dispatch, view)`, `.can(...args)` the same without `dispatch` (§6.1).
  A UI decides what to enable with `.can()`, `isActive()` and `getAttributes()` only (§2.2).
- **Read-only** (`editable: false`, `setEditable`) holds for the commands too, not only for the
  keyboard: the editor runs a command with a `dispatch` that applies a transaction only when it
  changes neither the document nor the stored marks, and returns `false` otherwise, also for
  `.can()`. Selection and search commands keep working; `setHTML` / `setJSON` do not go through
  the commands and still replace the content. A change of the mode dispatches an empty
  transaction, so the UIs that refresh on `transaction` follow it.
- **Replacing the content.** By default (`resetHistory: false`) `setHTML` / `setJSON` replace
  the whole document in one transaction, closed off from the changes before it
  (`closeHistory`), so the replacement is its own undo step; the selection goes to the start.
  `resetHistory: true` creates a new `EditorState` with the same plugins: every plugin state
  starts over, the history included, and `input` is emitted with `transaction: null`. Both
  first remove the browser selection when it lies inside the editor: the browser keeps it up to
  date while the old nodes are removed, which made a load up to 25× slower; a focused editor
  gets its selection back from ProseMirror after the update
  ([PERFORMANCE.md](PERFORMANCE.md#bulk-changes)).
- **Loaded content.** Every new state (creation, `resetHistory`) gets one empty transaction
  marked `LOAD_META`, not undoable: plugins use it to normalize what was loaded (the `Table`
  extension fixes irregular tables there, §7.1).
- **Events** come from a typed emitter (`src/core/events.ts`): `input` and `selectionchange`
  are derived from each transaction. Extensions add their own events by module augmentation
  of `EditorEvents` and emit them through their context (§6).
- `editor.view`, `editor.state` and `editor.schema` are public as an escape hatch to
  ProseMirror; the default UI uses `editor.view` only to anchor popovers and listen to DOM
  events (§9).

---

## 6. Extension API

Every feature is an extension. All extensions have the same shape; **copy an existing extension as
a template** (the reference extension is `src/extensions/bold/`).

```ts
// src/core/extension.ts
interface ExtensionSpec<Options extends object = Record<string, never>> {
  name: string;                     // camelCase, unique
  priority?: number;                // default 100. Higher = earlier in schema order and
                                    // higher keymap precedence
  defaultOptions?: Options;
  nodes?(options: Options): Record<string, NodeSpec>;
  marks?(options: Options): Record<string, MarkSpec>;
  commands?(ctx: ExtensionContext<Options>): Partial<CommandFactories>;
  keymap?(ctx: ExtensionContext<Options>): Record<string, Command>;
  inputRules?(ctx: ExtensionContext<Options>): InputRule[];
  plugins?(ctx: ExtensionContext<Options>): Plugin[];
}

interface ExtensionContext<Options> {
  options: Readonly<Options>;
  schema: Schema;
  editor: Editor;
  // Emits an editor event. An extension adds its events to `EditorEvents` by module
  // augmentation, as it does for `Commands` (e.g. `imageRejected` of `Image`).
  emit<E extends keyof EditorEvents>(event: E, payload: EditorEvents[E]): void;
}

interface Extension<Options extends object = object> {
  readonly name: string;
  readonly priority: number;
  readonly options: Readonly<Options>;
  readonly spec: ExtensionSpec<Options>;
}

function defineExtension<Options extends object = Record<string, never>>(
  spec: ExtensionSpec<Options>,
): (options?: Partial<Options>) => Extension<Options>;
```

### 6.1 Commands and typing

Commands are standard ProseMirror `Command`s produced by factories. Each extension declares its
commands by **module augmentation** of the `Commands` interface:

```ts
// src/extensions/bold/index.ts
import { toggleMark } from 'prosemirror-commands';
import type { Command } from 'prosemirror-state';
import { defineExtension } from '../../core/extension';

declare module '../../core/types' {
  interface Commands {
    toggleBold: () => Command;
  }
}

export const Bold = defineExtension({
  name: 'bold',
  marks: () => ({
    bold: {
      parseDOM: [/* see §7.2 */],
      toDOM: () => ['strong', 0],
    },
  }),
  commands: ({ schema }) => ({
    toggleBold: () => toggleMark(schema.marks.bold!),
  }),
  keymap: ({ editor }) => ({
    'Mod-b': (_state, _dispatch) => editor.commands.toggleBold(),
  }),
});
```

`editor.commands.x(...args)` runs `factory(...args)(state, dispatch, view)` and returns the boolean
result. `editor.commands.x.can(...args)` runs it without `dispatch`, except in read-only mode
(§5), where both run with a `dispatch` that discards the changes of the content.

### 6.2 ExtensionManager rules

1. Extensions are flattened and sorted by `priority` (desc), then by order of appearance.
2. Duplicate extension names, node/mark names or command names → `StiloError`.
3. The schema requires `doc`, `paragraph` and `text`; otherwise → `StiloError`.
   `Paragraph` has priority 1000 so it is the first `block` node (ProseMirror's default block).
   Since `Text` and `Document` are always present, the commands every UI needs live there:
   `insertText` in `Text`, the selection commands (`select`, `selectNode`, `selectAll`) in
   `Document`.
4. Schema mark order (affects nesting in HTML output, outermost first):
   `link`, `highlight`, `textStyle`, `bold`, `italic`, `underline`, `strike`, `subscript`,
   `superscript`, `code`. `textStyle` is inside `highlight` because browsers give `<mark>` its
   own text color (`MarkText`), which would hide a color set outside it. The first three have
   priorities 103, 102, 101; the other marks keep the default 100 and follow the
   `defaultExtensions` order.
5. Plugin order: input rules plugin, then `Backspace: undoInputRule` (it applies only right after
   an input rule, so it may take precedence over every extension), then keymaps (by priority),
   then other plugins (by priority), then `baseKeymap` from `prosemirror-commands` last. With
   `markdownShortcuts: false` the first two are left out and no `inputRules` is called.

### 6.3 Default extensions

`defaultExtensions(options?)` (`src/extensions/default-extensions/`) returns every built-in
extension, in the order that gives the mark nesting of rule 4; `{ <name>: false }` leaves one
out, `{ <name>: { ...options } }` configures it. The list and the options are in
[API.md](API.md) §4. A new extension is added there and to `src/extensions/index.ts`.

### 6.4 Node views

Some nodes are drawn in the editor by a node view that adds controls. The controls are never
content: `getHTML()` comes from the schema's `toDOM` (§7), not from the editor's DOM.

- `taskItem` (`TaskItemView`): `<li data-checked>` with an `input.stilo-task-item__checkbox` and
  the content in `div.stilo-task-item__content`. Outside the editor, `content.css` draws a box
  from `data-checked` for content under the class `stilo-content`.
- `table` (`TableView` of `prosemirror-tables`, installed by `columnResizing`): draws the
  `<colgroup>` from the cells' `colwidth`.
- `image` and `figure` (`ImageView`): wraps the `<img>` in `span.stilo-image` with two side
  handles that resize it; `content.css` explains their placement. A figure is a
  `figure.stilo-figure` holding that span and its caption in a `div` (the content element:
  ProseMirror removes what else a content element holds), with `stilo-figure--empty` while the
  caption is empty. ProseMirror selects a node on a click only when it is an atom: the `Image`
  extension selects a figure on a click on its image (`handleClickOn`). On a tap ProseMirror
  (`prosemirror-view` 1.44.1 and later) also gives the focus to the editor, which opens the
  virtual keyboard: `ImageView` selects its node on a tap itself and prevents the `mousedown`,
  which ProseMirror then ignores. With `any-pointer: coarse` the handles have a 44px wide touch
  area.

### 6.5 Changes to many nodes

Every step of a transaction rebuilds the nodes on its path, the list of top-level blocks
included, so a step per item costs time proportional to items × blocks. A command that changes
many nodes builds the new content and replaces it in **one step**: `setTextCase` (the top-level
blocks the selection touches), `toggleTaskChecked` (the siblings holding the items), the table
commands (`prosemirror-tables` makes a step per cell, so they run on a document holding only the
table, which then replaces it). Plugins follow the same rule: the `Table` extension wraps
`tableEditing`, whose search for changed tables cost quadratic time on a change to every block,
so that it looks only at the changed range (`findDiffStart` / `findDiffEnd`). Without
`dispatch` (`can()`), a command answers at the first node it would change and prepares nothing:
the default toolbar asks every command about the selection after every change. Measurements:
[PERFORMANCE.md](PERFORMANCE.md#bulk-changes).

---

## 7. HTML contract

`getHTML()` output is **canonical**: semantic HTML5, void elements without slash (`<br>`, `<hr>`,
`<img>`), no pretty-printing, attributes in the order listed below, no editor-internal attributes.

### 7.1 Nodes

| Node | Output | Also parsed from | Attributes |
|---|---|---|---|
| `doc` | — | — | content `block+` |
| `paragraph` | `<p>` | `p`, `div` (fallback) | `textAlign` (F-308): `<p style="text-align: center">`, `null` for left; `lineHeight` (F-312): `<p style="line-height: 1.5">`, `null` when unset |
| `heading` | `<h1>`…`<h6>` | same | `level` 1–6, `textAlign` and `lineHeight` as `paragraph` |
| `blockquote` | `<blockquote>` | same | content `block+` |
| `horizontalRule` | `<hr>` | same | — |
| `hardBreak` | `<br>` | same | inline |
| `bulletList` | `<ul>` | `ul` | content `listItem+` |
| `orderedList` | `<ol start="n">` | `ol` | `start` (omitted when 1) |
| `listItem` | `<li>` | `li` | content `paragraph block*`; a single paragraph without attributes is written without `<p>` (`compactParagraphs`, ADR 0001) |
| `codeBlock` | `<pre><code class="language-x">` | `pre` (whitespace kept, `<br>` → newline, inner elements reduced to their text) | `language` (class omitted when null), from the first `language-*` class of the `<code>` or else of the `<pre>`; content `text*`, no marks |
| `taskList` | `<ul data-type="taskList">` | same | content `taskItem+` |
| `taskItem` | `<li data-checked="true\|false">` | `li` inside a `taskList` (`checked` only for `data-checked="true"`) | `checked`; content `paragraph block*`; a single paragraph without attributes is written without `<p>` (`compactParagraphs`, ADR 0001) |
| `table` | `<table>`, with `<colgroup>` when a column has a width (ADR 0005) | `table` | content `tableRow+` |
| `tableRow` | `<tr>` | `tr` (`thead`, `tbody`, `tfoot` flattened: the rows keep their order) | content `(tableCell \| tableHeader)*` |
| `tableCell` / `tableHeader` | `<td>` / `<th>` | same | `colspan`, `rowspan` (omitted when 1; clamped to 1000 and 65534 as browsers do), `colwidth` (`data-colwidth`, ADR 0005); content `block+`; a single paragraph without attributes is written without `<p>` (`compactParagraphs`, ADR 0001) |
| `image` | `<img src alt title width height>` | `img[src]` (not inside a `figure`) | inline atom (F-601); `src` per SPEC NFR-2 (SVG data URLs dropped); empty attributes omitted; `width` and `height` are whole pixels, other values (`50%`) dropped |
| `figure` | `<figure><img src alt title width height><figcaption>…</figcaption></figure>` | `figure` containing an `img[src]` outside its `figcaption` | block, `isolating`; attrs `src`, `alt`, `title`, `width`, `height` as `image`; content one `figcaption`; `<figcaption>` omitted when the caption is empty |
| `figcaption` | `<figcaption>` | the `figcaption` of a `figure`, reduced to what a caption takes: blocks become lines joined by `<br>`, images are dropped | content `caption*`; every mark |

Notes on the nodes:

- **Block styles belong to the schema.** `textAlign` and `lineHeight` are attributes of
  `paragraph` and `heading` (`core/helpers/block-style.ts`), so content keeps them without the
  `TextAlign` and `LineHeight` extensions, which only add the commands. Changing the block type
  (`setTextblockType`, also the heading input rule) keeps both. A block without styles shares
  one default attribute object (memory: [PERFORMANCE.md](PERFORMANCE.md#bulk-changes)). A list
  item's paragraph with a style keeps its `<p>`: `compactParagraphs` unwraps only paragraphs
  without attributes.
- **Text case changes the characters** (`TextCase`, F-213): the HTML never has
  `text-transform`.
- **Code block lines.** A line break inside a `codeBlock` is a `\n` character. `hardBreak`
  declares itself the schema's `linebreakReplacement`, so a code block turned into another
  textblock gets a `<br>` for each newline, and back. `code: true` turns off marks and input
  rules inside it. `language` matches `^[\w-]+$`, the class the sanitizer keeps.
- **Captions** (T-064). A `figure` always holds a `figcaption`, empty or not, so that a caption
  can be written later; the HTML leaves an empty one out. Its content is the node group
  `caption`, which `text` and `hardBreak` join: an inline node another extension adds stays out
  of captions until it joins the group. No list of marks: every mark of the loaded extensions
  applies. Being inline only, the caption cannot take blocks: block commands answer `false`
  there, paste (`handlePaste`) and `setHTML` (`getContent` of the parse rule) keep the inline
  content, a hard break between two blocks, and leave images out. `Enter` leaves the caption
  for a new paragraph after the figure, `Backspace` at its start selects the figure, `Delete`
  at its end does nothing (no merge with the next block).
- **Tables** use `prosemirror-tables` (`TableMap`, commands, the `tableEditing` and
  `columnResizing` plugins) with our own node specs and the names of §4.1. `tableEditing` fixes
  irregular tables (missing cells, overlapping spans, widths that disagree) when a transaction
  changes them; the `Table` extension also fixes those of a loaded document, in the empty
  transaction (`LOAD_META`, no undo step) the `Editor` applies to every new state, so
  `getHTML()` never changes after the first edit.

### 7.2 Marks

| Mark | Output | Also parsed from |
|---|---|---|
| `link` | `<a href target rel>` | `a[href]` with a non-empty allowed `href` (`isAllowedHref`). Attributes `href` and `target` (`_blank` or none); `rel` is not stored: it is written as `noopener noreferrer nofollow` when `target="_blank"`, and dropped on input. Not inclusive (typing at its end does not extend it) |
| `textStyle` | `<span style="font-family; font-size; color">` | `span[style]`, `font[face/size/color]` (`size` 1–7 → `10px`, `13px`, `16px`, `18px`, `24px`, `32px`, `48px`; other values dropped); dropped when no allowed property remains. Attributes `fontFamily`, `fontSize`, `color` (F-208, F-210, F-211). The mark excludes itself, so a nested `<span>`/`<font>` would drop the outer values: the innermost one also takes the values of the enclosing ones (CSS inheritance). A command that removes the last attribute removes the mark |
| `highlight` | `<mark>` or `<mark style="background-color: x">` | `mark`, and a `background-color` style on any element; `transparent` counts as no color (Google Docs writes it on every span). Attribute `color` (`null` for a plain `<mark>`) |
| `bold` | `<strong>` | `strong`, `b` (except Google Docs `<b style="font-weight:normal">`), `font-weight: bold \| ≥600` |
| `italic` | `<em>` | `em`, `i`, `font-style: italic` |
| `underline` | `<u>` | `u`, `text-decoration: underline` |
| `strike` | `<s>` | `s`, `del`, `strike`, `text-decoration: line-through` |
| `subscript` / `superscript` | `<sub>` / `<sup>` | same, `vertical-align: sub/super`; mutually exclusive |
| `code` | `<code>` | `code`; excludes all other marks except `link` (see below) |

Mark exclusion: every mark except `link` declares `group: 'formatting'`, and `code` declares
`excludes: 'formatting'`. Naming the group instead of the marks keeps the schema valid when some
marks are disabled. `setMark` (and so every `set*`/`toggle*` command) returns `false` where an
existing mark excludes the new one, so `commands.toggleBold.can()` is `false` inside code.
Marks that exclude each other replace each other instead: `subscript` and `superscript` are both
in the group `script` and declare `excludes: 'script'`, so setting one removes the other.

### 7.3 Inline styles: allowlist and normalization

Rules: semantic HTML first; inline `style` **only** for free-valued properties; classes never in
content (exceptions in §7.4).

Allowed CSS properties (anything else is dropped on input):

| Property | Used by | Normalization |
|---|---|---|
| `font-family` | `textStyle` | Split by comma, trim, strip quotes, re-quote with `'` when the name contains anything other than letters/digits/hyphen; joined with `, ` |
| `font-size` | `textStyle` | Must match `^\d+(\.\d+)?(px\|pt\|em\|rem\|%)$` (lowercased), else dropped |
| `color` | `textStyle` | See color rule |
| `background-color` | `highlight` | See color rule |
| `text-align` | `paragraph`, `heading` | `left\|center\|right\|justify`; `start` → `left`; `left` is the default and is omitted on output |
| `width` | `<col>` of `table` (ADR 0005) | Whole pixels: `^\d+(\.\d+)?px$`, rounded; zero and other units dropped |
| `line-height` | `paragraph`, `heading` | A unitless number `^\d+(\.\d+)?$` or a percentage of one (`115%` → `1.15`), rounded to 2 decimals without trailing zeros; zero, `normal` and lengths (`24px`, `1.5em`) dropped |

Color rule: `#rgb`/`#rrggbb` → lowercase `#rrggbb`; `rgb(r, g, b)` and `rgba(..., 1)` → `#rrggbb`;
`rgba` with alpha < 1 → `rgba(r, g, b, a)`; a lowercase keyword `^[a-z]{3,20}$` is kept unless it
is `inherit`, `initial`, `unset`, `revert`, `currentcolor`; anything else dropped.

Output format: properties in the table order, `prop: value` joined with `; `, no trailing `;`.
`serializeHTML` rewrites every `style` attribute with `sanitizeStyle`, because ProseMirror sets
styles through `style.cssText` and the browser re-serializes them (trailing `;`, `rgb()`).
Example: `<span style="font-family: 'Times New Roman', serif; font-size: 12pt; color: #ff0000">`.

All parsing/normalization/building of style strings goes through `src/core/html/css.ts`
(`parseStyle`, `normalizeColor`, `normalizeFontSize`, `normalizeFontFamily`, `normalizeTextAlign`,
`normalizeLineHeight`, `normalizeWidth`, `buildStyle`). Extensions never handle raw style
strings themselves.

### 7.4 Exceptions (non-style attributes in content)

- `class="language-<x>"` on `<code>` inside `<pre>` (de-facto standard for highlighters).
- `data-type="taskList"` and `data-checked` for task lists.
- `data-colwidth` on `<td>` / `<th>`: the column widths, which the editor reads back; the
  `<colgroup>` written next to them is what other pages display
  ([ADR 0005](decisions/0005-table-column-widths.md)).

### 7.5 Idempotence

For every extension, tests verify: `getHTML()` after `setHTML(getHTML())` is identical.

### 7.6 Content styles (`content.css`)

`content.css` is needed with or without the default UI: it holds the base CSS of ProseMirror,
`prosemirror-gapcursor` and `prosemirror-tables`, and the defaults of the content, scoped to the
class `stilo-content`. The editable element has that class; content shown elsewhere (a page that
displays the saved HTML) gets the same look inside an element with that class.

- **The editable area** (`:where(.stilo-content.ProseMirror)`, no specificity, so any rule of
  the page replaces it): `padding: 12px 16px` and `min-height: 6em`, so that an editor without
  styles of its own is usable. No border, which belongs to the container of the page, and the
  focus outline of the browser.
- **Editor only** (`.ProseMirror`): the node view controls (§6.4: task checkbox, image handles,
  shown while the image or its figure is selected and the editor editable), the column resize
  handle and selected cells, the placeholder, the search matches. An empty caption is hidden,
  except while its figure is selected or holds the cursor (`stilo-figure--active`, a decoration
  computed from the selection only): it then shows `captionPlaceholder`.
- **Outside the editor** (`.stilo-content:not(.ProseMirror)`): the task list box is drawn from
  `data-checked` with `li::before`, since the checkbox is not in the HTML.
- **Large documents**: top-level blocks have `content-visibility: auto` (ADR 0003); a block
  that has never been rendered is 3em tall. Containment stops margins from collapsing through a
  block, so the first and last child of a blockquote and of a table cell have no outer margin.
- Images are never wider than the content (`max-width: 100%; height: auto`).

Colors are `--stilo-*` custom properties with a fallback in every `var()`, so the file works
without `ui.css`; those shared with the UI (`--stilo-color-text`, `-muted`, `-border`, `-hover`,
`-focus`) take the value set for the UI ([UI.md](UI.md) §7). The fallbacks are the light
colors. Inside `@supports (color: light-dark(#000, #fff))`, a `:where(:root)` block sets every
color the content uses as a `light-dark(light, dark)` pair (the same values as `ui.css`), so the
content follows the `color-scheme` of the page like the UI, and browsers without `light-dark()`
stay light. The text and the background of the content are the page's own; the gap cursor
takes the text color (`currentColor`), like the caret. Only the content uses:

| Property | Light | Dark | Use |
|---|---|---|---|
| `--stilo-color-selected-cell` | `rgb(9 105 218 / 0.12)` | `rgb(56 139 253 / 0.2)` | Tint of selected table cells |
| `--stilo-color-table-header` | `#f6f8fa` | `#151b23` | Header cell background |
| `--stilo-color-search-match` | `#fff1a8` | `rgb(187 128 9 / 0.4)` | Search match |
| `--stilo-color-search-current` | `#ffb347` | `#9e6a03` | Selected search match |

---

## 8. Input pipeline

```
setHTML(html)           paste (transformPastedHTML)          drop
     │                          │                             │
     │                   inert DOMParser ──► paste cleanup     │
     │                   (Word, GDocs, tables) ► string         │
     ▼                          ▼                             ▼
                sanitize()  — DOMPurify, Stilo-owned instance
                                │
                ProseMirror DOMParser.fromSchema(schema) — parse rules (§7)
                                │
                          document / slice
```

`src/core/html/sanitize.ts`:

- Uses a **dedicated DOMPurify instance** created lazily with `DOMPurify(window)`. Hooks are added
  only to that instance, never to the default export (it is shared with the host application).
- `ALLOWED_TAGS`: `p div span br hr h1 h2 h3 h4 h5 h6 blockquote pre code ul ol li table thead
  tbody tfoot tr th td colgroup col img figure figcaption a strong b em i u s del strike sub sup
  mark font`.
- `ALLOWED_ATTR`: `href target rel title src alt width height start colspan rowspan style class
  data-type data-checked data-colwidth face size color`. `ALLOW_DATA_ATTR: false`.
- Hooks: `style` filtered through the §7.3 allowlist; `class` reduced to `language-*` values;
  `href`/`src` protocol checks per SPEC NFR-2.
- Unknown tags are unwrapped (content kept), as per DOMPurify default `KEEP_CONTENT`.

`src/core/html/serialize.ts`: `DOMSerializer.fromSchema(schema).serializeFragment()` into a
container of a detached document (`document.implementation.createHTMLDocument()`), then
`innerHTML`.

Paste cleanup (`src/core/html/paste/`, F-703, F-704) runs on pasted HTML before the sanitizer, on
a document parsed with an inert `DOMParser` (no scripts run, no images load):

- **Microsoft Word** (HTML with the `urn:schemas-microsoft-com:office:word` namespace or the
  `Word.Document` meta): the `<o:p>` paragraph ends are removed; list paragraphs
  (`mso-list: l0 level1 lfo1`) become `<ul>` / `<ol>` nested by level, one list per run of
  consecutive list paragraphs. The marker (the `mso-list: Ignore` span) is removed and gives the
  type: `1.`, `a)`, `iv.` are numbered (a number above 1 gives `start`), anything else is a
  bullet. Built on the clipboard format of Word for Windows (test fixtures, not verified with
  Word yet); Word on the web is not recognized.
- **Google Docs** (a `docs-internal-guid-*` wrapper): a `<br>` between the blocks of the wrapper
  (an empty paragraph) becomes an empty `<p>`.
- **Base style**, for both: Word and Google Docs write the font, size, color and line height of
  the document on every run of text. For each of `font-family`, `font-size`, `color` and
  `line-height`, the normalized value that covers most of the pasted characters is removed
  everywhere; the text that differs keeps its value, and when most of the text has no value
  nothing is removed. `font-size` is also removed inside headings (the level gives the size).
  Accepted cost: a fragment that is all red, pasted alone, loses its red.
- **Every paste**: a heading that is the first child of a `<li>` becomes a `<p>` (a list item
  starts with a paragraph; otherwise the list breaks around it). A table whose cells have no
  `data-colwidth` gets it from the pixel widths it carries
  ([ADR 0005](decisions/0005-table-column-widths.md)): its `<col>` elements (`width` attribute,
  `style="width"`, `span`), else the `width` of the cells that span one column; the column of each
  cell follows `colspan` and the `rowspan` of the rows above. Other units (`%`, `em`) are not
  read: those columns stay fluid. `setHTML` reads widths from `data-colwidth` only.

Image files (`Image` extension): a paste or a drop whose data has no HTML turns each PNG, JPEG,
GIF or WebP file into an `image` with a base64 `data:` URL, in place of the selection (paste) or
at the drop point (`dropPoint`: next to a figure when dropped on its caption); a file over
`maxInlineBytes` or of another type is reported with the `imageRejected` event. Data with HTML
is inserted as HTML, so an image copied from a web page keeps its URL. In a caption, paste keeps
only what the caption takes (§7.1, *Captions*); image files are ignored there.

`Mod-Shift-v` pastes the plain text of the clipboard (F-705): ProseMirror's own behavior while
Shift is held, also when the clipboard has HTML.

Plain-text paste uses ProseMirror's default: every line becomes a paragraph, runs of empty lines
collapse (so `getText()` pasted back gives the same blocks), whitespace is kept as typed.

ProseMirror's `data-pm-slice` attribute (open depths and wrapping nodes of a copied slice) is
**not** in `ALLOWED_ATTR`: its context carries arbitrary node attributes, so pasted HTML is
never trusted with it. Accepted cost: a single whole list item (or the paragraph of a blockquote)
copied and pasted into an empty paragraph arrives as a plain paragraph.

### 8.1 Output pipeline (copy)

```
getHTML()                                  copy / cut / drag
     │                                            │
DOMSerializer (schema toDOM)          clipboardSerializer (same, per call)
     │                                            │
     └──────► canonical post-processing ◄─────────┘
              (styles via css.ts; compactParagraphs, ADR 0001)
```

Copied HTML follows §7 exactly, plus ProseMirror's `data-pm-slice` on the first element; the
plain text separates blocks with a blank line (`textBetween`), the same rule as `getText()`.

### 8.2 Drag and drop (move)

ProseMirror moves a dragged selection by deleting it and inserting the slice at the drop point. When
the selection covers whole textblocks (triple click, or from the start of a block to the end of
another), that is a move of blocks, and ProseMirror's default treats it as a move of text: it keeps
the emptied blocks behind, and dropped inside the text of another block it merges the text into it.
`createDropMovePlugin()` (`src/core/drop.ts`, added by the `Editor` after the extension plugins)
makes it a move of blocks.

- **Dropped inside text** (`handleDrop`, sibling blocks only): the target textblock is split at the
  drop point and the blocks go between the halves; at the start or end of its text they go before or
  after it, so no half is empty. Inside a list item the item is split too and every block gets its
  own item; blocks that cannot start an item (headings) split the list instead. Dropped on
  themselves, the blocks do not move.
- **Emptied source** (`appendTransaction` on `uiEvent: 'drop'`, also after ProseMirror's own drops
  between blocks): the textblock the move left empty is deleted, together with the containers left
  holding only it (list item, list, blockquote). It stays when the selection did not cover whole
  blocks, for a copy (`Ctrl` held, `Option` on macOS: the block is not emptied), or when its parent
  cannot lose it (the only block of the document, the first paragraph of a list item).

All of it belongs to the same undo step as the move.

---

## 9. Default UI (`src/ui/`)

The detailed design (modules, types, DOM, behavior, styles) is in [`docs/UI.md`](UI.md).

- Separate entry `stilo-editor/ui`, fully optional (see §2.2). It uses only the public core API
  (`editor.commands` and their `.can()`, `editor.isActive()`, `editor.getAttributes()`, events).
  It touches `editor.view` only
  to anchor popovers to the selection and to listen to DOM events on `view.dom`.
- Customization levels, from least to most effort:
  1. CSS custom properties / overriding `ui.css`;
  2. toolbar configuration (which items, which groups, order) and custom items;
  3. replacing single UI parts (e.g. own link dialog) through options;
  4. no default UI at all: core only + `content.css`, custom UI on the public API.
- `createToolbar(editor, { container, items, messages })`. `items` is an array of groups; each
  entry is the ID of a default item or a custom item object (UI.md §3.1).
- Toolbar items have a fixed shape (`kind: 'button' | 'dropdown'`, label key, `run(editor)`
  (buttons also get a `context` with UI services such as `openLinkPopover()`),
  optional `isActive`, `isEnabled`, `isAvailable`). State refresh on `transaction` events,
  batched with `requestAnimationFrame`.
- Icons from `lucide`; floating elements positioned by `@floating-ui/dom` through one popover
  component (ADR 0002). Strings from `src/ui/i18n/<locale>.ts` (`en` default, `it`).
- Plain DOM, no framework. Styling in `src/styles/ui.css` with `--stilo-*` custom properties.

---

## 10. Testing

Three layers, dense where the risk is high:

- **Unit** (Vitest + jsdom), colocated `*.test.ts`: HTML in and out, sanitizing, commands, keys
  and input rules, with the helpers of `tests/helpers/`. Part of `npm run check`.
- **E2E** (Playwright, `tests/e2e/`): what needs a real browser (typing, clipboard, drag and
  drop, the UI, layout) on the demo page in Chromium, Firefox and WebKit.
- **Security**: the XSS vectors of `tests/fixtures/xss/` through the sanitizer and a paste.

What every extension tests is in [AGENTS.md](../AGENTS.md) §5; how to write the tests (helpers,
selection markers, the rules that keep E2E tests faithful to real input) is in
[guides/testing.md](guides/testing.md).

## 11. Benchmarks

`bench/` per SPEC NFR-1. Generators are deterministic (seeded). Benchmarks load the benchmark
page (`/bench/`: the full editor and UI, no `getHTML()` per update), drive the editor through
`window.__stilo` (`bench/api.ts`) and record metrics via `performance.now()` with a forced
layout, plus real key presses through Event Timing. Every document is measured first; a final
`budgets` test writes `bench/results/<date>.json` and checks `bench/budgets.ts`.
`bench/results/baseline.json` is the committed reference run (ADR 0003). Config:
`playwright.bench.config.ts` (Chromium, Vite dev server on port 5179).

The page's panel runs bulk operations by hand, far beyond human use (50,000 paragraphs, select
all, a change to every block); the demo stays for ordinary use. `__stilo.measure(operation)`
splits the time of an operation into phases: the command, `applyTransaction` (state),
`updateState` (view), the editor's event listeners, the forced layout, the next animation frame
(where the toolbar refreshes) and the paint of that frame. For readers:
[`docs/PERFORMANCE.md`](PERFORMANCE.md).

## 12. Collaboration readiness (M4)

- `History` is an extension providing the `undo`/`redo` commands. The future `Collaboration`
  extension provides the same commands via Yjs undo; using both together is a duplicate-command
  error by design.
- No state outside the ProseMirror document and plugin states; no reliance on DOM state.
- Node views must be pure functions of node attributes.

---

## 13. Decision log

| # | Decision | Date |
|---|---|---|
| D-01 | Build directly on ProseMirror: learning, full ownership, fully open source | 2026-10-10 |
| D-02 | HTML is the public in/out format; ProseMirror JSON is optional | 2026-10-10 |
| D-03 | Semantic HTML first; inline style only for free values with an allowlist; classes only for UI | 2026-10-10 |
| D-04 | Headless core + optional, decoupled UI in one package with subpath exports; no monorepo (§2.2) | 2026-10-10 |
| D-05 | Vanilla TS first; framework wrappers later | 2026-10-10 |
| D-06 | Toolchain: npm, Vite, Vitest+jsdom, Playwright, Biome, TS strict | 2026-10-10 |
| D-07 | History is a swappable extension (Yjs later) | 2026-10-10 |
| D-08 | Images (M2): inline `image` + block `figure` with plain-text caption; local (base64) and remote picker with alt/title/caption; upload callback, alignment, rich captions in M3 | 2026-10-10 |
| D-09 | Performance verified by benchmarks with budgets (NFR-1) | 2026-10-10 |
| D-10 | Code and docs in English | 2026-10-10 |
| D-11 | `setHTML`/`setJSON` take an options object; replacement is undoable by default, `resetHistory: true` starts fresh | 2026-10-10 |
| D-12 | Single-paragraph list items are written without `<p>`; option `compactParagraphs` ([ADR 0001](decisions/0001-tight-list-items.md)) | 2026-10-11 |
| D-13 | UI popovers positioned with Floating UI; native `title` tooltips in M1; `absolute` strategy in a host that scrolls with the anchor ([ADR 0002](decisions/0002-floating-ui.md)) | 2026-10-12 |
| D-14 | Top-level blocks use `content-visibility: auto`; performance budgets calibrated on the first measurement ([ADR 0003](decisions/0003-performance-baseline.md)) | 2026-10-12 |
| D-15 | Find and replace on `SearchQuery` of `prosemirror-search`, with our own incremental highlight plugin capped at 1,000 matches ([ADR 0004](decisions/0004-find-and-replace.md)) | 2026-10-14 |
| D-16 | Table column widths written twice: `data-colwidth` on the cells, read back, and a `<colgroup>` for display ([ADR 0005](decisions/0005-table-column-widths.md)) | 2026-10-14 |
| D-17 | Framework wrappers are subpath exports (`stilo-editor/react`, `stilo-editor/vue`, `stilo-editor/svelte`) with the framework as an optional peer dependency; a primitive and a ready component; content not controlled ([ADR 0006](decisions/0006-framework-wrappers.md)) | 2026-10-20 |
| D-19 | Figure captions (T-064, replaces the caption part of D-08): inline content with every mark of the loaded extensions and hard breaks, no blocks or images, edited in the document; the image dialog takes a plain-text caption only when inserting, so it never overwrites the caption's styles | 2026-10-21 |
| D-18 | Dark theme through `light-dark()` color defaults and the page's `color-scheme`, no class and no JS; full screen fills the browser window with `position: fixed` on the box of the toolbar and the editor, in the top layer through the Popover API where it exists (else `--stilo-z-fullscreen`), not the Fullscreen API ([UI.md](UI.md) §7, §8) | 2026-10-21 |
