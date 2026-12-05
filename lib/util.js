const colorEnabled = Boolean(process.stdout.isTTY) && !('NO_COLOR' in process.env);

const paint = (code) => (text) => (colorEnabled ? `\x1b[${code}m${text}\x1b[0m` : String(text));

export const bold = paint('1');
export const dim = paint('2');
export const red = paint('31');
export const green = paint('32');
export const yellow = paint('33');

export function today() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function slugify(input) {
  const slug = String(input)
    .trim()
    .toLowerCase()
    .replace(/['"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'untitled';
}

export function num(value) {
  return Number(value).toLocaleString('en-US');
}

export function signed(value) {
  const amount = Number(value) || 0;
  if (amount === 0) return '0';
  return amount > 0 ? `+${num(amount)}` : `-${num(Math.abs(amount))}`;
}

export function truncate(text, max) {
  const value = String(text ?? '');
  return value.length <= max ? value : `${value.slice(0, Math.max(0, max - 1))}…`;
}

export function table(headers, rows) {
  const widths = headers.map((header, index) =>
    Math.max(String(header).length, ...rows.map((row) => String(row[index] ?? '').length)),
  );
  const line = (row) => row.map((cell, index) => String(cell ?? '').padEnd(widths[index])).join('  ').trimEnd();
  const divider = widths.map((width) => '─'.repeat(width)).join('  ');
  return [bold(line(headers)), dim(divider), ...rows.map(line)].join('\n');
}
