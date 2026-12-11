#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ai from '../lib/ai.js';
import * as git from '../lib/git.js';
import * as log from '../lib/log.js';
import * as projects from '../lib/projects.js';
import * as store from '../lib/store.js';
import * as update from '../lib/update.js';
import { exportProjectPdf } from '../lib/pdf.js';
import {
  bold, dim, green, red, yellow, num, signed, slugify, table, today, truncate,
} from '../lib/util.js';

const TOOL_ROOT = path.resolve(fileURLToPath(import.meta.url), '../..');
const TEMPLATE_DIR = path.join(TOOL_ROOT, 'templates', 'project');
const IGNORED_ENTRIES = ['.checkpoints/', '.ai/', 'exports/', 'node_modules/'];

const HELP = [
  'write-in-git checkpoints',
  '',
  'Usage:',
  '  npm run save "<label>"              commit a checkpoint (notes from LOG.md)',
  '  npm run new <slug> ["Title"]        scaffold projects/<slug>/',
  '  npm run list [slug]                 checkpoint history',
  '  npm run show <id>                   export a checkpoint to .checkpoints/<id>/',
  '  npm run diff <id>                   word + text diff since a checkpoint',
  '  npm run restore <id> <file>         bring one file back from a checkpoint',
  '  npm run stats                       word-count progress over time',
  '  npm run update                      check or apply WIG template updates',
  '  npm run about                       refresh ABOUT-PROJECTS.md project index',
  '  npm run export <slug> [-- --out f]  print projects/<slug>/final/ to PDF',
  '',
  'AI (optional, OpenAI-compatible endpoint):',
  '  npm run ai:label                    suggest label + notes from the diff',
  '  npm run ai:review <file>            editorial review into .ai/',
  '  npm run ai:draft <slug> "<premise>" draft into .ai/',
  '',
  'The full CLI form works too: node bin/checkpoint.js <command> [args].',
  'Checkpoint ids are the numbers shown by "npm run list" (1, 2, 3, …).',
  'Describe what you are changing under "## Pending" in LOG.md before saving.',
  'AI: set AI_API_KEY, optionally AI_BASE_URL and AI_MODEL (OPENAI_API_KEY works too).',
  'PDF: needs Chrome, Edge, or Chromium; set CHROME_PATH if it is not found.',
].join('\n');

function parseId(value) {
  const id = Number(String(value ?? '').replace(/^#/, ''));
  if (!Number.isInteger(id) || id < 1) {
    throw new Error(`Expected a checkpoint id, got: ${value ?? '(nothing)'}`);
  }
  return id;
}

function parseFlags(args, { values = [] } = {}) {
  const positional = [];
  const flags = {};

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }

    const [name, inline] = arg.slice(2).split('=');
    if (values.includes(name)) {
      const value = inline ?? args[index + 1];
      if (value === undefined) throw new Error(`Missing value for --${name}`);
      flags[name] = value;
      if (inline === undefined) index += 1;
    } else {
      flags[name] = inline ?? true;
    }
  }

  return { positional, flags };
}

function renderTemplate(text, vars) {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => vars[key] ?? '');
}

function clip(text, max) {
  const value = String(text ?? '');
  return value.length <= max ? value : `${value.slice(0, max)}\n\n[truncated]`;
}

function ensureSetup(root) {
  const ignorePath = path.join(root, '.gitignore');
  const existing = fs.existsSync(ignorePath) ? fs.readFileSync(ignorePath, 'utf8') : '';
  const lines = existing.split(/\r?\n/).map((line) => line.trim());
  const missing = IGNORED_ENTRIES.filter((entry) => !lines.includes(entry));

  if (missing.length) {
    const prefix = existing.trim() ? `${existing.trimEnd()}\n\n` : '';
    fs.writeFileSync(ignorePath, `${prefix}# checkpoint scratch space\n${missing.join('\n')}\n`);
  }

  const logPath = path.join(root, 'LOG.md');
  if (!fs.existsSync(logPath)) fs.writeFileSync(logPath, log.PREAMBLE);

  const aboutPath = path.join(root, projects.ABOUT_FILE);
  if (!fs.existsSync(aboutPath)) fs.writeFileSync(aboutPath, projects.ABOUT_PREAMBLE);
  projects.updateAboutProjects(root);
}

function snapshotFiles(root) {
  return ['checkpoints.json', 'CHECKPOINTS.md', 'LOG.md', 'ABOUT-PROJECTS.md', '.gitignore'].map((relative) => {
    const full = path.join(root, relative);
    return { relative, text: fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null };
  });
}

function restoreSnapshot(root, snapshot) {
  for (const { relative, text } of snapshot) {
    const full = path.join(root, relative);
    if (text === null) fs.rmSync(full, { force: true });
    else fs.writeFileSync(full, text);
  }
}

function repoRelativePath(root, target) {
  const absolute = path.resolve(root, target);
  const relative = path.relative(root, absolute);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Path is outside the repository: ${target}`);
  }
  return relative.split(path.sep).join('/');
}

function projectContext(root, relative) {
  const parts = String(relative).split('/');
  const slug = parts[0] === 'projects' && parts[1] ? parts[1] : 'repo';
  const dir = path.join(root, 'projects', slug);

  const read = (name) => {
    const file = path.join(dir, name);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  };

  const brief = read('README.md');
  const outline = read('outline.md');
  const notes = read(path.join('notes', 'notes.md'));
  const title = brief.match(/^#\s+(.+)$/m)?.[1]?.trim() || slug;

  return {
    slug,
    title,
    brief: clip(brief, 6000),
    outline: clip(outline, 6000),
    notes: clip(notes, 3000),
  };
}

function printUsage(result) {
  const usage = result.usage;
  if (usage && (usage.prompt_tokens != null || usage.completion_tokens != null)) {
    console.log(dim(`  ${num(usage.prompt_tokens ?? 0)} prompt + ${num(usage.completion_tokens ?? 0)} completion tokens · ${result.model}`));
  } else {
    console.log(dim(`  model: ${result.model}`));
  }
}

function writeSuggestion(root, relative, heading, content, model) {
  const target = path.join(root, ...relative.split('/'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  fs.writeFileSync(target, `# ${heading}\n\n_Generated ${stamp} · ${model}_\n\n${content.trim()}\n`);
  return relative;
}

function parseLabelResponse(content) {
  const match = content.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]);
      if (parsed.label) {
        return {
          label: String(parsed.label).trim(),
          notes: String(parsed.notes ?? '').trim(),
        };
      }
    } catch {
      // Fall through to the plain-text fallback below.
    }
  }

  const lines = content.trim().split('\n').filter(Boolean);
  const first = lines[0] ?? 'writing checkpoint';
  return {
    label: truncate(first.replace(/^label:\s*/i, '').trim(), 80) || 'writing checkpoint',
    notes: lines.slice(1).join(' ').trim(),
  };
}

function cmdNew(args) {
  const root = git.root();
  const slugArg = args[0];
  if (!slugArg) throw new Error('Usage: checkpoint new <slug> ["Title"]');

  const slug = slugify(slugArg);
  const title = args.slice(1).join(' ').trim() || slugArg.trim();
  const projectDir = path.join(root, 'projects', slug);
  if (fs.existsSync(projectDir)) throw new Error(`projects/${slug} already exists.`);

  const vars = { title, slug, date: today() };
  const files = [
    ['README.md', 'README.md'],
    ['outline.md', 'outline.md'],
    ['draft.md', path.join('drafts', 'main.md')],
    ['notes.md', path.join('notes', 'notes.md')],
  ];

  for (const [template, destination] of files) {
    const content = renderTemplate(fs.readFileSync(path.join(TEMPLATE_DIR, template), 'utf8'), vars);
    const target = path.join(projectDir, destination);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }

  fs.mkdirSync(path.join(projectDir, 'final'), { recursive: true });
  fs.writeFileSync(path.join(projectDir, 'final', '.gitkeep'), '');
  ensureSetup(root);

  console.log(`${green('✓')} Created projects/${slug}/ (${title})`);
  console.log(dim('  Next: write, add notes under "## Pending" in LOG.md, then save a checkpoint.'));
}

function cmdSave(args) {
  const label = args.join(' ').trim();
  if (!label) throw new Error('Usage: checkpoint save "<what changed>"');

  const root = git.root();
  ensureSetup(root);

  if (!git.statusPorcelain(root)) {
    console.log(yellow('Nothing to checkpoint — the working tree is clean.'));
    return;
  }

  const entries = store.load(root);
  const previous = entries[entries.length - 1] ?? null;
  const id = (previous?.id ?? 0) + 1;
  const notes = log.readPending(root);
  const { files: current, total } = projects.wordStats(root);

  const files = {};
  for (const [file, words] of Object.entries(current)) {
    const before = previous?.files?.[file]?.words ?? 0;
    files[file] = { words, delta: words - before };
  }
  for (const [file, info] of Object.entries(previous?.files ?? {})) {
    if (!(file in current)) files[file] = { words: 0, delta: -info.words };
  }

  const sortedFiles = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
  const totalWords = total;
  const wordDelta = totalWords - (previous?.totalWords ?? 0);
  const entry = { id, date: today(), label, notes, totalWords, wordDelta, files: sortedFiles };

  const changedFiles = Object.values(sortedFiles).filter((file) => file.delta !== 0).length;
  const summary = [
    `Files: ${changedFiles} changed · ${signed(wordDelta)} words`,
    `Total: ${num(totalWords)} words`,
  ].join('\n');
  const message = [`checkpoint: [${id}] ${label}`, notes, summary].filter(Boolean).join('\n\n');

  const snapshot = snapshotFiles(root);
  try {
    entries.push(entry);
    store.save(root, entries);
    store.writeTimeline(root, entries);
    log.appendEntry(root, entry);
    git.addAll(root);
    git.commit(root, message);
  } catch (error) {
    restoreSnapshot(root, snapshot);
    git.execGit(['reset', '-q'], { cwd: root, allowFail: true });
    throw error;
  }

  const hash = git.shortHead(root);
  console.log(`${green('✓')} Checkpoint #${id} saved ${dim(`(${hash})`)} — ${label}`);
  console.log(`  ${num(totalWords)} words (${signed(wordDelta)}) · ${changedFiles} file${changedFiles === 1 ? '' : 's'} changed`);
  if (!notes) {
    console.log(dim('  Tip: describe what you changed under "## Pending" in LOG.md before saving.'));
  }
}

function cmdList(args) {
  const root = git.root();
  let entries = store.load(root);

  if (args[0]) {
    const prefix = `projects/${slugify(args[0])}/`;
    entries = entries.filter((entry) => Object.keys(entry.files).some((file) => file.startsWith(prefix)));
  }

  if (!entries.length) {
    console.log(yellow('No checkpoints yet.'));
    return;
  }

  const rows = entries.map((entry) => [
    `#${entry.id}`,
    entry.date,
    truncate(entry.label, 42),
    num(entry.totalWords),
    signed(entry.wordDelta),
    String(Object.values(entry.files).filter((file) => file.delta !== 0).length),
  ]);

  console.log(table(['#', 'Date', 'Checkpoint', 'Words', 'Δ', 'Files'], rows));
}

function cmdShow(args) {
  const id = parseId(args[0]);
  const root = git.root();
  const commit = git.findCommit(root, id);
  if (!commit) throw new Error(`Checkpoint #${id} not found in git history.`);

  ensureSetup(root);
  const outDir = path.join(root, '.checkpoints', String(id));
  fs.rmSync(outDir, { recursive: true, force: true });

  const files = git.filesAt(root, commit)
    .filter((file) => file.startsWith('projects/') && projects.MD.test(file));

  for (const file of files) {
    const target = path.join(outDir, ...file.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, git.fileAt(root, commit, file) ?? '');
  }

  console.log(`${green('✓')} Checkpoint #${id} exported to .checkpoints/${id}/`);
  console.log(dim(`  ${files.length} markdown file${files.length === 1 ? '' : 's'} — read-only copy, your working tree is untouched.`));
}

function cmdDiff(args) {
  const id = parseId(args[0]);
  const root = git.root();
  const commit = git.findCommit(root, id);
  if (!commit) throw new Error(`Checkpoint #${id} not found in git history.`);

  const entry = store.load(root).find((item) => item.id === id);
  const { files: current, total } = projects.wordStats(root);
  const previous = entry?.files ?? {};
  const paths = [...new Set([...Object.keys(previous), ...Object.keys(current)])].sort();

  const rows = [];
  for (const file of paths) {
    const before = previous[file]?.words ?? 0;
    const after = current[file] ?? 0;
    if (before !== after) rows.push([truncate(file, 52), num(before), num(after), signed(after - before)]);
  }

  console.log(bold(`Word changes since checkpoint #${id}`));
  console.log(rows.length ? table(['File', 'Before', 'Now', 'Δ'], rows) : dim('  No word-count changes.'));
  console.log('');

  const previousTotal = entry?.totalWords ?? 0;
  console.log(`Total: ${num(previousTotal)} → ${num(total)} words (${signed(total - previousTotal)})`);

  console.log('', bold('Text diff'));
  const stat = git.diff(root, commit, ['--stat']);
  console.log(stat || dim('  No differences in tracked files.'));
  const full = stat ? git.diff(root, commit) : '';
  if (full) console.log(`\n${full}`);
}

function cmdRestore(args) {
  const id = parseId(args[0]);
  const target = args.slice(1).join(' ').trim();
  if (!target) throw new Error('Usage: checkpoint restore <id> <path/to/file>');

  const root = git.root();
  const commit = git.findCommit(root, id);
  if (!commit) throw new Error(`Checkpoint #${id} not found in git history.`);

  const relative = repoRelativePath(root, target);
  const content = git.fileAt(root, commit, relative);
  if (content === null) throw new Error(`${relative} does not exist in checkpoint #${id}.`);

  const destination = path.join(root, ...relative.split('/'));
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, content);

  console.log(`${green('✓')} Restored ${relative} from checkpoint #${id}.`);
  console.log(dim('  Review it, then save a new checkpoint if you want to keep it.'));
}

function cmdUpdate(args) {
  const { flags } = parseFlags(args, { values: ['remote'] });
  const root = git.root();
  const remoteOverride = flags.remote;
  const apply = flags.apply === true || flags.yes === true;
  const noBackup = flags['no-backup'] === true;

  const info = update.checkUpdate(root, remoteOverride);

  console.log(bold('WIG update check'));
  console.log(`  Remote: ${info.remote}`);
  console.log(`  Current: ${info.localVersion || '?'} (${info.localHash.slice(0, 12)})`);
  console.log(`  Latest:  ${info.remoteVersion || '?'} (${info.remoteHash.slice(0, 12)})`);

  if (info.upToDate) {
    console.log(green('  Local is up to date or ahead of the remote.'));
    return;
  }

  console.log(yellow(`  ${info.changed.length} system file${info.changed.length === 1 ? '' : 's'} would change.`));
  for (const file of info.changed) console.log(dim(`    ${file}`));

  if (!apply) {
    console.log('');
    console.log(dim('Run `npm run update -- --apply` to apply this update.'));
    console.log(dim('Use `--no-backup` to skip creating a backup branch.'));
    return;
  }

  const result = update.applyUpdate(root, { remote: info.remote, noBackup });
  console.log('');
  console.log(`${green('✓')} Updated WIG system files.`);
  if (result.backup) console.log(dim(`  Backup branch: ${result.backup}`));
  console.log(dim('  Review with `git diff --cached`, then commit normally.'));
}

function cmdStats() {
  const root = git.root();
  const entries = store.load(root);
  if (!entries.length) {
    console.log(yellow('No checkpoints yet.'));
    return;
  }

  const max = Math.max(...entries.map((entry) => entry.totalWords), 1);
  const rows = entries.map((entry) => {
    const width = Math.max(1, Math.round((entry.totalWords / max) * 24));
    return [
      `#${entry.id}`,
      entry.date,
      truncate(entry.label, 30),
      '█'.repeat(width).padEnd(24),
      num(entry.totalWords),
      signed(entry.wordDelta),
    ];
  });

  console.log(table(['#', 'Date', 'Checkpoint', 'Progress', 'Words', 'Δ'], rows));
}

function cmdExport(args) {
  const { positional, flags } = parseFlags(args, { values: ['out'] });
  const slugArg = positional[0];
  if (!slugArg) throw new Error('Usage: checkpoint export <slug> [--out <file.pdf>]');

  const root = git.root();
  ensureSetup(root);
  const result = exportProjectPdf({
    root,
    slug: slugify(slugArg),
    outPath: flags.out ? path.resolve(root, flags.out) : null,
  });

  const size = Math.max(1, Math.round(fs.statSync(result.output).size / 1024));
  console.log(`${green('✓')} Exported ${result.files.length} file${result.files.length === 1 ? '' : 's'} to ${path.relative(root, result.output)} (${size} KB)`);
  console.log(dim(`  ${result.title} · printed with ${path.basename(result.browser)}`));
}

async function cmdAiLabel(args) {
  const { flags } = parseFlags(args, { values: ['model'] });
  const root = git.root();
  ensureSetup(root);

  const status = git.execGit(['status', '--short'], { cwd: root, allowFail: true }) ?? '';
  const diff = git.execGit(['diff', 'HEAD'], { cwd: root, allowFail: true })
    || git.execGit(['diff'], { cwd: root, allowFail: true })
    || '';
  const pending = log.readPending(root);

  if (!status.trim() && !diff.trim() && !pending) {
    throw new Error('Nothing to summarize — no changes and no Pending notes.');
  }

  const entries = store.load(root);
  const recent = entries.slice(-5).map((entry) => `- ${entry.label}`).join('\n') || '(none)';

  const result = await ai.chat([
    {
      role: 'system',
      content: 'You write checkpoint labels for a Markdown writing repository. Given the current diff and pending notes, summarize the writing change. Return ONLY compact JSON: {"label": "...", "notes": "..."}. label: at most 60 characters, specific, no trailing period. notes: 1-3 sentences describing what changed and why, for the checkpoint log.',
    },
    {
      role: 'user',
      content: [
        `Recent checkpoints:\n${recent}`,
        `Pending notes:\n${pending || '(none)'}`,
        `Git status:\n${clip(status, 3000) || '(clean)'}`,
        `Diff (truncated):\n${clip(diff, 12000) || '(no tracked diff)'}`,
      ].join('\n\n'),
    },
  ], { model: flags.model, temperature: 0.2, maxTokens: 500 });

  const suggestion = parseLabelResponse(result.content);
  const body = [
    `**Label:** ${suggestion.label}`,
    '',
    '## Pending notes',
    '',
    suggestion.notes || '_No notes suggested._',
  ].join('\n');

  writeSuggestion(root, '.ai/label.md', 'Suggested checkpoint label', body, result.model);

  console.log(`${bold('Suggested label:')} ${suggestion.label}`);
  if (suggestion.notes) console.log(`${bold('Notes:')} ${suggestion.notes}`);
  console.log(dim('Saved to .ai/label.md — copy the notes into "## Pending" in LOG.md, then save.'));
  printUsage(result);
}

async function cmdAiReview(args) {
  const { positional, flags } = parseFlags(args, { values: ['model'] });
  const target = positional[0];
  if (!target) throw new Error('Usage: checkpoint ai review <file>');

  const root = git.root();
  ensureSetup(root);
  const relative = repoRelativePath(root, target);
  const absolute = path.join(root, ...relative.split('/'));
  if (!fs.existsSync(absolute)) throw new Error(`File not found: ${relative}`);
  if (!projects.MD.test(relative)) throw new Error('ai review expects a Markdown file.');

  const context = projectContext(root, relative);
  const prose = clip(fs.readFileSync(absolute, 'utf8'), 16000);

  const result = await ai.chat([
    {
      role: 'system',
      content: 'You are an experienced, constructively critical editor. Return Markdown only. Be specific and quote short phrases. Do not rewrite the whole piece and do not add commentary about being an AI.',
    },
    {
      role: 'user',
      content: [
        `Project: ${context.title}`,
        `Brief:\n${context.brief || '(none)'}`,
        `Outline:\n${context.outline || '(none)'}`,
        `Draft (${relative}):\n\n${prose}`,
        'Write a review with these sections: What works, Structure and pacing, Line-level notes, Next actions.',
      ].join('\n\n'),
    },
  ], { model: flags.model, temperature: 0.3, maxTokens: 2000 });

  const name = path.basename(relative, path.extname(relative));
  const relativeOut = `.ai/review/${context.slug}-${name}.md`;
  writeSuggestion(root, relativeOut, `Review — ${relative}`, result.content, result.model);

  console.log(`${green('✓')} Review written to ${relativeOut}`);
  console.log(dim('  Suggestions only — edit the draft yourself, then save a checkpoint.'));
  printUsage(result);
}

async function cmdAiDraft(args) {
  const { positional, flags } = parseFlags(args, { values: ['model', 'words'] });
  const slugArg = positional.shift();
  const premise = positional.join(' ').trim();
  if (!slugArg || !premise) throw new Error('Usage: checkpoint ai draft <slug> "<premise>" [--words 800]');

  const root = git.root();
  ensureSetup(root);
  const slug = slugify(slugArg);
  if (!fs.existsSync(path.join(root, 'projects', slug))) {
    throw new Error(`projects/${slug} not found. Create it with "checkpoint new".`);
  }

  const words = Number(flags.words ?? 800);
  if (!Number.isFinite(words) || words < 100 || words > 5000) {
    throw new Error('--words must be between 100 and 5000.');
  }

  const context = projectContext(root, `projects/${slug}/README.md`);
  const result = await ai.chat([
    {
      role: 'system',
      content: 'You are a careful writer. Produce clean Markdown prose. No preamble, no meta commentary, no "As an AI". Follow the project brief and outline.',
    },
    {
      role: 'user',
      content: [
        `Project: ${context.title}`,
        `Brief:\n${context.brief || '(none)'}`,
        `Outline:\n${context.outline || '(none)'}`,
        context.notes ? `Working notes:\n${context.notes}` : '',
        `Write roughly ${words} words on this premise: ${premise}`,
      ].filter(Boolean).join('\n\n'),
    },
  ], {
    model: flags.model,
    temperature: 0.7,
    maxTokens: Math.min(4000, Math.max(400, Math.round(words * 1.8))),
  });

  const relativeOut = `.ai/draft/${slug}.md`;
  writeSuggestion(root, relativeOut, `Draft — ${context.title}`, result.content, result.model);

  console.log(`${green('✓')} Draft written to ${relativeOut} (${num(projects.countWords(result.content))} words)`);
  console.log(dim('  Read and edit it, then copy into drafts/ and save a checkpoint. Nothing was applied automatically.'));
  printUsage(result);
}

async function cmdAi(args) {
  const [subcommand, ...rest] = args;
  switch (subcommand) {
    case 'label':
      await cmdAiLabel(rest);
      break;
    case 'review':
      await cmdAiReview(rest);
      break;
    case 'draft':
      await cmdAiDraft(rest);
      break;
    case undefined:
    case '--help':
    case '-h':
      console.log(HELP);
      break;
    default:
      throw new Error(`Unknown ai command: ${subcommand}`);
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);

  try {
    switch (command) {
      case 'new':
        cmdNew(args);
        break;
      case 'save':
        cmdSave(args);
        break;
      case 'list':
        cmdList(args);
        break;
      case 'show':
        cmdShow(args);
        break;
      case 'diff':
        cmdDiff(args);
        break;
      case 'restore':
        cmdRestore(args);
        break;
      case 'about':
      case 'about-projects':
      case 'projects':
        projects.updateAboutProjects(git.root());
        console.log(`${green('✓')} Updated ${projects.ABOUT_FILE}`);
        break;
      case 'update':
        cmdUpdate(args);
        break;
      case 'stats':
        cmdStats();
        break;
      case 'export':
        cmdExport(args);
        break;
      case 'ai':
        await cmdAi(args);
        break;
      case undefined:
      case 'help':
      case '--help':
      case '-h':
        console.log(HELP);
        break;
      default:
        console.error(red(`Unknown command: ${command}`));
        console.log(HELP);
        process.exitCode = 1;
    }
  } catch (error) {
    console.error(red('Error: ') + (error?.message ?? String(error)));
    process.exitCode = 1;
  }
}

await main();
