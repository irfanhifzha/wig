import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { escapeHtml, renderMarkdown } from './markdown.js';
import { walkMarkdown } from './projects.js';
import { truncate } from './util.js';

const CSS = `
@page { size: A4; margin: 22mm 20mm 20mm; }
* { box-sizing: border-box; }
body {
  margin: 0;
  color: #171412;
  font-family: Georgia, "Times New Roman", serif;
  font-size: 11.5pt;
  line-height: 1.65;
  print-color-adjust: exact;
  -webkit-print-color-adjust: exact;
}
h1, h2, h3, h4, h5, h6 {
  font-family: "Helvetica Neue", Arial, sans-serif;
  line-height: 1.25;
  color: #111;
  margin: 1.4em 0 0.5em;
  break-after: avoid;
}
h1 { font-size: 24pt; margin-top: 0; }
h2 { font-size: 16pt; }
h3 { font-size: 13pt; }
h4 { font-size: 11.5pt; }
p { margin: 0 0 0.9em; }
a { color: #0b5cad; text-decoration: none; }
code {
  font-family: ui-monospace, "SFMono-Regular", Consolas, monospace;
  font-size: 0.9em;
  background: #f3f1ee;
  padding: 0.1em 0.25em;
  border-radius: 3px;
}
pre {
  background: #f6f4f1;
  border: 1px solid #e4dfd8;
  padding: 10pt 12pt;
  border-radius: 4px;
  white-space: pre-wrap;
  word-wrap: break-word;
  font-size: 9.5pt;
  line-height: 1.45;
  break-inside: avoid;
}
pre code { background: none; padding: 0; font-size: 1em; }
blockquote {
  margin: 0 0 1em;
  padding-left: 1em;
  border-left: 3px solid #d6cec2;
  color: #4a443d;
}
ul, ol { margin: 0 0 1em; padding-left: 1.4em; }
li { margin-bottom: 0.25em; }
hr { border: 0; border-top: 1px solid #dcd6cc; margin: 2em 0; }
table {
  width: 100%;
  border-collapse: collapse;
  margin: 0 0 1em;
  font-family: Arial, sans-serif;
  font-size: 10pt;
  break-inside: avoid;
}
th, td { border: 1px solid #d0c9be; padding: 5pt 7pt; text-align: left; vertical-align: top; }
th { background: #f4f1ec; }
img { max-width: 100%; height: auto; }
.doc + .doc { break-before: page; }
`;

function which(name) {
  try {
    const tool = process.platform === 'win32' ? 'where' : 'which';
    const output = execFileSync(tool, [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return output.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? null;
  } catch {
    return null;
  }
}

function platformCandidates() {
  const env = process.env;
  if (process.platform === 'win32') {
    return [
      env.CHROME_PATH,
      env.PROGRAMFILES && path.join(env.PROGRAMFILES, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      env['PROGRAMFILES(X86)'] && path.join(env['PROGRAMFILES(X86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
      env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      env.PROGRAMFILES && path.join(env.PROGRAMFILES, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      env['PROGRAMFILES(X86)'] && path.join(env['PROGRAMFILES(X86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ].filter(Boolean);
  }
  if (process.platform === 'darwin') {
    return [
      env.CHROME_PATH,
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ].filter(Boolean);
  }
  return [
    env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ].filter(Boolean);
}

function findBrowser() {
  for (const candidate of platformCandidates()) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }

  const names = process.platform === 'win32'
    ? ['chrome', 'msedge']
    : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];
  for (const name of names) {
    const found = which(name);
    if (found) return found;
  }

  throw new Error('Could not find Chrome, Edge, or Chromium. Install one or set CHROME_PATH to the browser executable.');
}

export function exportProjectPdf({ root, slug, outPath = null }) {
  const sourceDir = path.join(root, 'projects', slug, 'final');
  const files = walkMarkdown(sourceDir);
  if (!files.length) {
    throw new Error(`No Markdown in projects/${slug}/final/. Move the finished draft there first.`);
  }

  const browser = findBrowser();
  const output = outPath || path.join(root, 'exports', `${slug}.pdf`);
  fs.mkdirSync(path.dirname(output), { recursive: true });

  const firstHeading = fs.readFileSync(files[0], 'utf8').match(/^#\s+(.+)$/m);
  const title = firstHeading ? firstHeading[1].replace(/[*_`]/g, '').trim() : slug;

  const sections = files.map((file) => {
    const source = fs.readFileSync(file, 'utf8');
    return `<section class="doc">${renderMarkdown(source, { baseDir: path.dirname(file) })}</section>`;
  });

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>${CSS}</style>
</head>
<body>
${sections.join('\n')}
</body>
</html>
`;

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'checkpoint-export-'));
  const htmlPath = path.join(tempDir, 'export.html');
  fs.writeFileSync(htmlPath, html);

  try {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--disable-extensions',
      '--allow-file-access-from-files',
      '--no-first-run',
      '--no-default-browser-check',
      '--no-pdf-header-footer',
      `--user-data-dir=${path.join(tempDir, 'profile')}`,
      `--print-to-pdf=${output}`,
      pathToFileURL(htmlPath).href,
    ];

    const result = spawnSync(browser, args, { encoding: 'utf8', timeout: 120000, windowsHide: true });
    if (result.error) throw new Error(`Could not run ${browser}: ${result.error.message}`);

    if (!fs.existsSync(output) || fs.statSync(output).size === 0) {
      const detail = (result.stderr || result.stdout || '').trim();
      throw new Error(
        `PDF was not created${result.status ? ` (browser exited with ${result.status})` : ''}.`
        + (detail ? `\n${truncate(detail, 600)}` : ''),
      );
    }

    return { output, files, browser, title };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
