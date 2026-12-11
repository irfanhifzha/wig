# AGENTS.md

Instructions for AI agents (and humans) writing in this repository.

## What this repository is

A Markdown writing repo where every git commit is a labeled **checkpoint**.
Prose lives in `projects/`; git history is the versioning system; a small
zero-dependency CLI records labels, word counts, intent notes, and snapshots.

This is not a software project. Do not treat `projects/` as code.

## Layout

```text
projects/<slug>/
  README.md      # what the project is and who it is for
  outline.md     # structure and open questions
  drafts/        # working prose
  notes/         # research, fragments, sources
  final/         # polished output
LOG.md           # Pending = next change · History = what each checkpoint changed
checkpoints.json # generated record — do not hand-edit
CHECKPOINTS.md   # generated timeline — do not hand-edit
ABOUT-PROJECTS.md # project index (index block auto-generated)
templates/       # scaffolds used by `checkpoint new`
bin/, lib/       # the checkpoint CLI
.ai/             # AI suggestions (gitignored, never committed)
exports/         # generated PDFs (gitignored)
```

## Golden rules

1. **Write Markdown only.** No binary documents, no `.docx`/`.pdf` in git.
2. **Stay inside `projects/<slug>/`** unless the user asks for something else.
   Put working prose in `drafts/`, fragments in `notes/`, polished text in
   `final/`.
3. **Never run `git commit` directly** for writing changes. Checkpoints are
   created only with the CLI so labels, word counts, and `LOG.md` stay in sync.
4. **Only save a checkpoint when the user asks for one** (e.g. "save",
   "checkpoint this"). If they say "don't commit", leave the changes
   uncommitted — a checkpoint is a commit.
5. **Never edit `checkpoints.json` or `CHECKPOINTS.md` by hand.** They are
   generated. To correct a checkpoint, ask the user.
6. **Never rewrite the History section of `LOG.md`.** Only replace the
   placeholder under `## Pending` with notes for the next checkpoint.
7. **Do not `git push`** unless explicitly asked.
8. **Do not change the CLI, templates, or `.gitignore`** for a writing task
   unless the user asks. The CLI is intentionally zero-dependency Node.
9. **Match the existing voice and structure.** Read `README.md` and
   `outline.md` before drafting. Preserve the author's wording unless asked to
   rewrite.
10. **Treat `.ai/` as scratch space.** AI suggestions are never committed.
    Read and edit them before moving prose into `drafts/`; never apply output
    blindly and never copy it into `final/` without the author's approval.

## Before writing

- Read `projects/<slug>/README.md` and `outline.md`.
- Read the latest checkpoint entries in `LOG.md` to understand recent intent.
- Prefer small, scoped edits so each checkpoint has a readable diff.
- One top-level `#` heading per file; leave blank lines around headings, lists,
  and fenced code blocks.
- Do not insert meta-commentary ("as an AI…", "here is your draft") into prose.

## Checkpoint workflow

1. Write what you are about to change under `## Pending` in `LOG.md`, replacing
   `<!-- Notes for the next checkpoint go here. -->`.
2. Make the edits.
3. Check the working tree:
   ```bash
   git status --short
   ```
   `show`/`restore`/`diff`/`list`/`stats` never create a checkpoint. Only
   `save` does.
4. Save (only when the user asked):
   ```bash
   node bin/checkpoint.js save "<short label>"
   ```
   The CLI commits everything, including the notes from `## Pending`, and moves
   them into History. Do not add separate metadata commits.
5. Report the checkpoint id and hash, plus the word delta, to the user.

## Useful commands

| Command | Purpose |
| --- | --- |
| `node bin/checkpoint.js new <slug> "Title"` | Scaffold a project. |
| `node bin/checkpoint.js save "<label>"` | Commit a checkpoint (uses Pending notes). |
| `node bin/checkpoint.js list [slug]` | Checkpoint history. |
| `node bin/checkpoint.js stats` | Word-count progress. |
| `node bin/checkpoint.js show <id>` | Export an old draft to `.checkpoints/<id>/`. |
| `node bin/checkpoint.js diff <id>` | Word changes + text diff since a checkpoint. |
| `node bin/checkpoint.js restore <id> <file>` | Bring one file back from a checkpoint. |
| `node bin/checkpoint.js about` | Refresh the project index in `ABOUT-PROJECTS.md`. |
| `node bin/checkpoint.js update` | Check or apply updates from the WIG template remote. |

## If the user asks for new writing

- Put it in `projects/<slug>/drafts/<topic>.md` unless told otherwise.
- Keep it as plain prose in the user's voice; no outlines disguised as drafts
  unless an outline was requested.
- Word counts are approximate and based on `projects/**/*.md`. Do not try to
  game them, and do not write filler to inflate progress.
- When a draft is finished and approved, the user decides whether it moves to
  `final/`.
