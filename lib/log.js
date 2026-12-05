import fs from 'node:fs';
import path from 'node:path';

import { num, signed } from './util.js';

export const PREAMBLE = `# Checkpoint log

> What are you changing in this commit? Write it under **Pending**, then save.
> The notes are attached to the checkpoint, added to the commit message, and
> moved into History. Use \`node bin/checkpoint.js save "short label"\`.

## Pending

<!-- Notes for the next checkpoint go here. -->

## History
`;

function sectionBody(text, heading) {
  const match = text.match(new RegExp(`^## ${heading}[ \\t]*$`, 'm'));
  if (!match) return '';
  const rest = text.slice(match.index + match[0].length);
  const end = rest.search(/^## [A-Za-z][^\n]*$/m);
  return end >= 0 ? rest.slice(0, end) : rest;
}

export function readPending(rootDir) {
  const file = path.join(rootDir, 'log.md');
  if (!fs.existsSync(file)) return '';
  return sectionBody(fs.readFileSync(file, 'utf8'), 'Pending')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
}

function readHistory(text) {
  return sectionBody(text, 'History').trim();
}

function formatEntry(entry, notes) {
  const lines = [`### #${entry.id} · ${entry.date} · ${entry.label}`];
  if (notes) lines.push('', notes);

  const all = Object.entries(entry.files);
  const changed = all.filter(([, info]) => info.delta !== 0);
  const shown = changed.length ? changed : all;

  if (shown.length) {
    lines.push('', '**Files**');
    for (const [file, info] of shown) {
      lines.push('- `' + file + '` — ' + num(info.words) + ' words (' + signed(info.delta) + ')');
    }
  } else {
    lines.push('', '_No project files yet._');
  }

  lines.push('', '_' + num(entry.totalWords) + ' words total (' + signed(entry.wordDelta) + ')_', '', '---');
  return lines.join('\n');
}

export function appendEntry(rootDir, entry) {
  const file = path.join(rootDir, 'log.md');
  const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : PREAMBLE;
  const pending = readPending(rootDir);
  const history = readHistory(existing);
  const block = formatEntry(entry, pending);

  const next = `${PREAMBLE.trimEnd()}\n\n${block}${history ? `\n\n${history}` : ''}\n`;
  fs.writeFileSync(file, next);
}
