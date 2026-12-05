import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function startsBlock(line) {
  return /^#{1,6}\s/.test(line)
    || /^\s*(```|~~~)/.test(line)
    || /^\s*>/.test(line)
    || /^\s*([-*+]|\d+\.)\s+/.test(line)
    || /^ {0,3}([-*_])( *\1){2,}\s*$/.test(line);
}

function isTableSeparator(line) {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line);
}

function splitRow(line) {
  return line
    .replace(/^\s*\|/, '')
    .replace(/\|\s*$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function inlineUrl(target, baseDir) {
  if (/^(https?:|mailto:|data:|file:|#)/i.test(target)) return target;
  const decoded = target.replace(/&amp;/g, '&');
  return escapeHtml(pathToFileURL(path.resolve(baseDir, decoded)).href);
}

function inline(text, baseDir) {
  let value = escapeHtml(text);
  value = value.replace(/`([^`]+)`/g, (_, code) => `<code>${code}</code>`);
  value = value.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g,
    (_, alt, src) => `<img src="${inlineUrl(src, baseDir)}" alt="${alt}">`);
  value = value.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g,
    (_, label, href) => `<a href="${inlineUrl(href, baseDir)}">${label}</a>`);
  value = value.replace(/(\*\*|__)(.+?)\1/g, '<strong>$2</strong>');
  value = value.replace(/(^|[^*_])(\*|_)([^*_\n]+?)\2/g, '$1<em>$3</em>');
  return value;
}

function renderTable(header, rows, baseDir) {
  const head = header.map((cell) => `<th>${inline(cell, baseDir)}</th>`).join('');
  const body = rows
    .map((row) => `<tr>${row.map((cell) => `<td>${inline(cell, baseDir)}</td>`).join('')}</tr>`)
    .join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/**
 * Small, dependency-free Markdown renderer for prose exports.
 * Supports headings, paragraphs, emphasis, links, images, lists, blockquotes,
 * code fences, horizontal rules, and pipe tables.
 */
export function renderMarkdown(source, { baseDir = process.cwd() } = {}) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }

    const fence = line.match(/^\s*(```+|~~~+)\s*([\w-]*)/);
    if (fence) {
      const code = [];
      i += 1;
      while (i < lines.length && !lines[i].trimStart().startsWith(fence[1])) {
        code.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (heading) {
      const level = heading[1].length;
      blocks.push(`<h${level}>${inline(heading[2], baseDir)}</h${level}>`);
      i += 1;
      continue;
    }

    if (/^ {0,3}([-*_])( *\1){2,}\s*$/.test(line)) {
      blocks.push('<hr>');
      i += 1;
      continue;
    }

    if (/^\s*>/.test(line)) {
      const quote = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      blocks.push(`<blockquote>${renderMarkdown(quote.join('\n'), { baseDir })}</blockquote>`);
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const header = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      blocks.push(renderTable(header, rows, baseDir));
      continue;
    }

    if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length) {
        const item = lines[i].match(/^\s*(?:[-*+]|\d+\.)\s+(.*)$/);
        if (!item) break;
        let text = item[1];
        i += 1;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i])) {
          text += ` ${lines[i].trim()}`;
          i += 1;
        }
        items.push(`<li>${inline(text, baseDir)}</li>`);
      }
      const tag = ordered ? 'ol' : 'ul';
      blocks.push(`<${tag}>${items.join('')}</${tag}>`);
      continue;
    }

    const paragraph = [line.trim()];
    i += 1;
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i])) {
      paragraph.push(lines[i].trim());
      i += 1;
    }
    blocks.push(`<p>${inline(paragraph.join(' '), baseDir)}</p>`);
  }

  return blocks.join('\n');
}
