import fs from 'node:fs';
import path from 'node:path';

export interface AuthorizedProjectRoot {
  name: string;
  root: string;
}

export const EXCLUDED_DIRS = new Set([
  '.git',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  '.next',
  '.pytest_cache',
  '.ruff_cache',
  'dist',
  'build',
  'coverage',
  '.idea',
  '.vscode',
]);

export const EXCLUDED_FILE_PATTERNS = [
  /^\.env(?:\..+)?$/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /^id_rsa/i,
  /^id_ed25519/i,
  /\.db(?:-wal|-shm)?$/i,
  /\.sqlite3?(?:-wal|-shm)?$/i,
];

export const SUPPORTED_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.json',
  '.md',
  '.mdx',
  '.txt',
  '.yaml',
  '.yml',
  '.toml',
  '.css',
  '.html',
  '.svg',
  '.sql',
  '.sh',
  '.ps1',
]);

export const MAX_FILES_LISTED = 120;
export const MAX_FILE_BYTES = 512_000;
export const MAX_READ_LINES = 150;
export const MAX_SEARCH_MATCHES = 30;
export const MAX_SEARCH_FILES_SCANNED = 300;
export const MAX_SUMMARY_FILES = 1500;

export function parseProjectRootsEnv(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  const parts: string[] = [];
  for (const chunk of raw.split(path.delimiter)) {
    for (const item of chunk.split(',')) {
      const cleaned = item.trim();
      if (cleaned) parts.push(cleaned);
    }
  }
  return parts;
}

export function getAuthorizedProjects(
  rawEnv = process.env.JARVIS_PROJECT_ROOTS
): AuthorizedProjectRoot[] {
  const candidates = parseProjectRootsEnv(rawEnv);
  const projects: AuthorizedProjectRoot[] = [];
  const usedNames = new Set<string>();
  const usedRoots = new Set<string>();

  for (const candidate of candidates) {
    try {
      const resolved = fs.realpathSync(candidate);
      const stat = fs.statSync(resolved);
      if (!stat.isDirectory() || usedRoots.has(resolved)) continue;
      const baseName = path.basename(resolved).toLowerCase() || 'project';
      let name = baseName;
      let suffix = 2;
      while (usedNames.has(name)) {
        name = `${baseName}-${suffix}`;
        suffix += 1;
      }
      usedNames.add(name);
      usedRoots.add(resolved);
      projects.push({ name, root: resolved });
    } catch {
      // Ignore nonexistent or unreadable configured roots.
    }
  }

  return projects;
}

export function isExcludedDir(name: string): boolean {
  return EXCLUDED_DIRS.has(name) || EXCLUDED_DIRS.has(name.toLowerCase());
}

export function isExcludedFile(name: string): boolean {
  return EXCLUDED_FILE_PATTERNS.some((pattern) => pattern.test(name));
}

export function isSupportedTextFile(filePath: string): boolean {
  const base = path.basename(filePath);
  if (isExcludedFile(base)) return false;
  const ext = path.extname(base).toLowerCase();
  return SUPPORTED_EXTENSIONS.has(ext) || base === 'Dockerfile' || base === 'LICENSE';
}

export function resolveWithinRoot(root: string, relativePath: string): string {
  const cleaned = (relativePath || '').trim().replaceAll('\\', '/');
  if (cleaned.startsWith('/') || /^[a-zA-Z]:/.test(cleaned) || cleaned.includes('\0')) {
    throw new Error('Absolute paths and null bytes are not allowed.');
  }

  const rootResolved = path.resolve(root);
  const candidate = path.resolve(rootResolved, cleaned || '.');
  const rel = path.relative(rootResolved, candidate);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Access outside the authorized project folder is denied.');
  }

  // Walk each component to reject symlinks.
  const segments = rel ? rel.split(path.sep) : [];
  let current = rootResolved;
  for (const segment of segments) {
    current = path.join(current, segment);
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) {
      throw new Error('Symbolic links are not allowed in project reads.');
    }
  }

  return candidate;
}

export function isBinaryBuffer(buf: Buffer): boolean {
  const limit = Math.min(buf.length, 4096);
  for (let i = 0; i < limit; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}
