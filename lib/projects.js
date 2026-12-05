import fs from 'node:fs';
import path from 'node:path';

export const MD = /\.mdx?$/i;

export function walkMarkdown(directory) {
  const found = [];
  if (!fs.existsSync(directory)) return found;

  const stack = [directory];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (MD.test(entry.name)) found.push(full);
    }
  }

  return found.sort();
}

export function countWords(text) {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>#|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned ? cleaned.split(' ').length : 0;
}

export function wordStats(rootDir) {
  const files = {};
  let total = 0;

  for (const absolute of walkMarkdown(path.join(rootDir, 'projects'))) {
    const relative = path.relative(rootDir, absolute).split(path.sep).join('/');
    const words = countWords(fs.readFileSync(absolute, 'utf8'));
    files[relative] = words;
    total += words;
  }

  return { files, total };
}
