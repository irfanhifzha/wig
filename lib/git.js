import { execFileSync } from 'node:child_process';

export function execGit(args, { cwd, allowFail = false, trim = true } = {}) {
  try {
    const stdout = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 32 * 1024 * 1024,
    });
    return trim ? stdout.replace(/\s+$/, '') : stdout;
  } catch (error) {
    if (allowFail) return null;
    const stderr = (error.stderr ?? '').toString().trim();
    const stdout = (error.stdout ?? '').toString().trim();
    throw new Error(stderr || stdout || `git ${args.join(' ')} failed`);
  }
}

export function root(cwd = process.cwd()) {
  const top = execGit(['rev-parse', '--show-toplevel'], { cwd, allowFail: true });
  if (!top) throw new Error('Not inside a git repository. Run `git init` first.');
  return top;
}

export function statusPorcelain(rootDir) {
  return execGit(['status', '--porcelain'], { cwd: rootDir });
}

export function addAll(rootDir) {
  execGit(['add', '-A'], { cwd: rootDir });
}

export function commit(rootDir, message) {
  execGit(['commit', '-q', '-m', message], { cwd: rootDir });
}

export function shortHead(rootDir) {
  return execGit(['rev-parse', '--short', 'HEAD'], { cwd: rootDir });
}

export function findCommit(rootDir, id) {
  const output = execGit(['log', '--all', '--format=%H%x09%s'], { cwd: rootDir, allowFail: true });
  if (!output) return null;
  const prefix = `checkpoint: [${id}]`;
  for (const line of output.split('\n')) {
    const [hash, subject] = line.split('\t');
    if (subject && subject.startsWith(prefix)) return hash;
  }
  return null;
}

export function filesAt(rootDir, commitHash) {
  const output = execGit(['ls-tree', '-r', '--name-only', commitHash], { cwd: rootDir });
  return output ? output.split('\n').filter(Boolean) : [];
}

export function fileAt(rootDir, commitHash, relativePath) {
  return execGit(['show', `${commitHash}:${relativePath}`], { cwd: rootDir, allowFail: true, trim: false });
}

export function diff(rootDir, commitHash, extra = []) {
  return execGit(['diff', '--no-color', ...extra, commitHash], { cwd: rootDir, allowFail: true }) ?? '';
}
