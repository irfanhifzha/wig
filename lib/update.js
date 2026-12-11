import fs from 'node:fs';
import path from 'node:path';

import * as git from './git.js';
import * as projects from './projects.js';

export const DEFAULT_REMOTE = 'https://github.com/irfanhifzha/wig.git';
export const SYSTEM_PATHS = [
  'bin',
  'lib',
  'templates',
  'README.md',
  'AGENTS.md',
  '.gitignore',
  '.gitattributes',
];

export function getRemoteUrl(rootDir, override) {
  if (override) return override;
  const configured = git.execGit(['remote', 'get-url', 'origin'], { cwd: rootDir, allowFail: true });
  return configured || DEFAULT_REMOTE;
}

export function localHead(rootDir) {
  return git.execGit(['rev-parse', 'HEAD'], { cwd: rootDir });
}

export function latestRemoteCommit(remote) {
  const output = git.execGit(['ls-remote', remote, 'HEAD'], { allowFail: true });
  if (!output) throw new Error(`Could not reach remote: ${remote}`);
  const hash = output.trim().split(/\s+/)[0];
  if (!hash) throw new Error(`No HEAD found on remote: ${remote}`);
  return hash;
}

export function fetchRemote(rootDir, remote) {
  git.execGit(['fetch', remote, 'HEAD'], { cwd: rootDir });
}

export function readLocalPackage(rootDir) {
  const file = path.join(rootDir, 'package.json');
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function readRemotePackage(rootDir, ref = 'FETCH_HEAD') {
  const raw = git.execGit(['show', `${ref}:package.json`], { cwd: rootDir, allowFail: true, trim: false });
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function changedSystemFiles(rootDir) {
  const output = git.execGit(['diff', '--name-only', 'HEAD', 'FETCH_HEAD', '--', ...SYSTEM_PATHS], {
    cwd: rootDir,
    allowFail: true,
  });
  return output ? output.split('\n').filter(Boolean) : [];
}

function versionCompare(left, right) {
  const leftParts = String(left || '0').split('.').map((part) => Number.parseInt(part, 10) || 0);
  const rightParts = String(right || '0').split('.').map((part) => Number.parseInt(part, 10) || 0);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] || 0) - (rightParts[index] || 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export function isAncestor(rootDir, ancestor, descendant) {
  const result = git.execGit(['merge-base', '--is-ancestor', ancestor, descendant], {
    cwd: rootDir,
    allowFail: true,
  });
  return result !== null;
}

export function isClean(rootDir) {
  return git.statusPorcelain(rootDir) === '';
}

export function createBackupBranch(rootDir) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `wig-backup-${stamp}`;
  git.execGit(['branch', name, 'HEAD'], { cwd: rootDir });
  return name;
}

export function mergePackageJson(local, remote) {
  const result = { ...(local || {}) };
  if (remote?.version) result.version = remote.version;

  result.scripts = { ...(local?.scripts || {}), ...(remote?.scripts || {}) };
  result.dependencies = { ...(local?.dependencies || {}), ...(remote?.dependencies || {}) };
  result.devDependencies = { ...(local?.devDependencies || {}), ...(remote?.devDependencies || {}) };

  if (remote?.engines) result.engines = { ...(local?.engines || {}), ...remote.engines };
  if (remote?.type) result.type = remote.type;

  if (local?.name) result.name = local.name;
  else if (remote?.name) result.name = remote.name;
  if (local?.description) result.description = local.description;
  else if (remote?.description) result.description = remote.description;

  return result;
}

export function checkUpdate(rootDir, remoteOverride) {
  const remote = getRemoteUrl(rootDir, remoteOverride);
  const localHash = localHead(rootDir);
  const remoteHash = latestRemoteCommit(remote);
  fetchRemote(rootDir, remote);
  const changed = changedSystemFiles(rootDir);
  const localPackage = readLocalPackage(rootDir);
  const remotePackage = readRemotePackage(rootDir, 'FETCH_HEAD');
  const remoteIsAncestor = isAncestor(rootDir, remoteHash, localHash);
  const versionNotNewer = versionCompare(remotePackage?.version, localPackage?.version) <= 0 && Boolean(localPackage?.version);
  const upToDate = localHash === remoteHash || remoteIsAncestor || versionNotNewer;
  return {
    remote,
    localHash,
    remoteHash,
    upToDate,
    changed: upToDate ? [] : changed,
    localVersion: localPackage?.version ?? null,
    remoteVersion: remotePackage?.version ?? null,
    remoteIsAncestor,
    versionNotNewer,
  };
}

export function applyUpdate(rootDir, options = {}) {
  const remote = getRemoteUrl(rootDir, options.remote);
  const localHash = localHead(rootDir);
  const remoteHash = latestRemoteCommit(remote);

  if (localHash === remoteHash || isAncestor(rootDir, remoteHash, localHash)) {
    return { upToDate: true, remote, localHash, remoteHash, changed: [], backup: null };
  }

  const localPackage = readLocalPackage(rootDir);
  const remotePackage = readRemotePackage(rootDir, 'FETCH_HEAD') || null;
  if (localPackage?.version && remotePackage?.version && versionCompare(remotePackage.version, localPackage.version) <= 0) {
    return { upToDate: true, remote, localHash, remoteHash, changed: [], backup: null };
  }

  if (!isClean(rootDir)) {
    throw new Error('Working tree is not clean. Commit or stash changes before updating.');
  }

  fetchRemote(rootDir, remote);

  const changed = changedSystemFiles(rootDir);

  let backup = null;
  if (!options.noBackup) backup = createBackupBranch(rootDir);

  for (const relative of SYSTEM_PATHS) {
    if (relative === 'package.json') continue;
    git.execGit(['checkout', 'FETCH_HEAD', '--', relative], { cwd: rootDir, allowFail: true });
  }

  const currentPackage = readLocalPackage(rootDir);
  const fetchedPackage = readRemotePackage(rootDir, 'FETCH_HEAD');
  if (fetchedPackage) {
    const merged = mergePackageJson(currentPackage || {}, fetchedPackage);
    fs.writeFileSync(path.join(rootDir, 'package.json'), `${JSON.stringify(merged, null, 2)}\n`);
    git.execGit(['add', 'package.json'], { cwd: rootDir, allowFail: true });
  }

  try {
    projects.updateAboutProjects(rootDir);
  } catch {
    // Keep going; the index can be refreshed manually.
  }

  return {
    upToDate: false,
    remote,
    localHash,
    remoteHash,
    changed,
    backup,
  };
}
