# Writing checkpoints

A writing repo where every commit is a readable checkpoint. Plain Markdown and
plain git — plus a tiny zero-dependency CLI that adds labels, intent notes,
word counts, safe snapshots of old drafts, optional AI assistance, and PDF
export for finished work.

No database, no server, no lock-in: `checkpoints.json`, `log.md`, and
`CHECKPOINTS.md` are the only extra files, and they are all committed with the
draft they describe.

## Start your own writing repo

This repository is a **template**. Use a fresh copy for your actual writing, so
your checkpoint history starts empty.

**Recommended: download it.** On GitHub, choose *Code → Download ZIP*, extract
the folder, and write there. You get all the files with no template history or
remote attached.

**Or clone it, then reset the history:**

```bash
git clone <this-repo-url> my-writing
cd my-writing
rm -rf .git          # PowerShell: Remove-Item -Recurse -Force .git
git init
node bin/checkpoint.js new my-first-project "My First Project"
node bin/checkpoint.js save "start my writing repo"
```

Deleting `.git` is what makes it *your* repo. If you keep the cloned history,
your checkpoints pile on top of the template's commits, and `checkpoint list`
and `checkpoint stats` will show the template's own history too.

**Clone normally only to develop this template.** If you are changing the CLI,
templates, or docs in this repository, keep `.git` and commit as usual — that
history belongs to the template, not to a writer.

## Quick start (in your fresh copy)

```bash
node bin/checkpoint.js new my-essay "My Essay"

# write in projects/my-essay/drafts/main.md, then describe the change in
# log.md under "## Pending"

node bin/checkpoint.js save "rough first section"
```

## How a checkpoint works

1. You write what you are about to change under `## Pending` in `log.md`.
2. `save` commits all current changes as `checkpoint: [n] label`, putting those
   notes in the commit body and in the checkpoint record.
3. It records per-file word counts in `checkpoints.json`, moves the notes into
   the log's History, and regenerates `CHECKPOINTS.md`.
4. Everything stays local git. Push whenever you like.

## Commands

Run them with `node bin/checkpoint.js <command>`, or `npm run checkpoint -- <command>`.

| Command | What it does |
| --- | --- |
| `new <slug> ["Title"]` | Scaffold `projects/<slug>/` from `templates/project/`. |
| `save "<label>"` | Commit a checkpoint; uses notes from `log.md`. |
| `list [slug]` | Table of checkpoints, optionally filtered to one project. |
| `show <id>` | Export that checkpoint's markdown to `.checkpoints/<id>/` without touching your working tree. |
| `diff <id>` | Word-count changes plus the git text diff since a checkpoint. |
| `restore <id> <file>` | Copy one file from a checkpoint back into your working tree. |
| `stats` | Word-count progress across all checkpoints. |
| `export <slug> [--out <file>]` | Print every file in `projects/<slug>/final/` to a PDF. |
| `ai label` | Suggest a checkpoint label and Pending notes from the current diff. |
| `ai review <file>` | Write an editorial review to `.ai/review/`. |
| `ai draft <slug> "<premise>" [--words N]` | Write a draft to `.ai/draft/`. |

Checkpoint ids are the `#1`, `#2`, … numbers in `list` and `stats`.

### `show` vs `restore`

- `show` is non-destructive: it writes a read-only copy under `.checkpoints/`
  (gitignored), so you can reread an old draft while keeping your current one.
- `restore` overwrites a single working-tree file. Git still holds the
  overwritten version until your next commit, but `show` is safer for browsing.

## Layout

```text
projects/<slug>/
  README.md      # what this project is
  outline.md     # structure
  drafts/        # working prose
  notes/         # research, fragments
  final/         # polished output (source for PDF export)
templates/       # scaffold files used by `new`
lib/             # CLI helpers, Markdown renderer, PDF and AI clients
bin/checkpoint.js
checkpoints.json # append-only checkpoint record
CHECKPOINTS.md   # generated timeline (nice on GitHub)
log.md           # Pending: next change · History: what each checkpoint changed
.ai/             # AI suggestions (gitignored)
exports/         # generated PDFs (gitignored)
```

## PDF export

`export <slug>` renders every Markdown file in `projects/<slug>/final/` into a
single PDF at `exports/<slug>.pdf` (gitignored). It uses headless Chrome, Edge,
or Chromium; set `CHROME_PATH` if the browser is not found automatically.

Supported Markdown: headings, paragraphs, emphasis, links, images, lists,
blockquotes, fenced code blocks, horizontal rules, and pipe tables. The PDF uses
A4 pages with print-friendly serif typography and starts each source file on a
new page.

```bash
node bin/checkpoint.js export my-essay
node bin/checkpoint.js export my-essay --out dist/my-essay.pdf
```

## AI assistance (optional)

The `ai` commands talk to any OpenAI-compatible chat endpoint, using the
built-in `fetch` — still zero npm dependencies. Configure with environment
variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `AI_API_KEY` | — | Required. `OPENAI_API_KEY` is also accepted. |
| `AI_BASE_URL` | `https://api.openai.com/v1` | Endpoint root (any compatible provider). |
| `AI_MODEL` | `gpt-4o-mini` | Default model; override per command with `--model`. |

```bash
node bin/checkpoint.js ai review projects/my-essay/drafts/main.md
node bin/checkpoint.js ai draft my-essay "A short essay about rivers" --words 600
node bin/checkpoint.js ai label
```

**Safety model:** AI output is written only under `.ai/` (gitignored) and is
never applied automatically. Read it, edit it, copy what you want into
`drafts/`, then save a checkpoint. Because `.ai/` lives outside `projects/`, AI
text never inflates your word counts or shows up in diffs until you choose to
use it.

`ai label` reads the current diff plus Pending notes and writes a suggested
label and notes to `.ai/label.md`; copy them into `log.md` before saving.

## Word counts

Word counts are approximate: fenced code blocks and inline code are ignored,
and Markdown syntax is stripped before counting. They exist to show writing
progress, not to be exact.

## Notes

- The first `save` in a fresh repo commits the scaffolding, log, and manifest
  together as checkpoint `#1`.
- `save` refuses to run when there is nothing to commit.
- The CLI has no dependencies and works anywhere `git` and Node 18+ are
  available.
- PDF export is the only feature that needs an external program (a Chromium
  browser); the AI commands need an API key and network access.
