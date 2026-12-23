import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import {
  MAX_FILES_LISTED,
  MAX_FILE_BYTES,
  MAX_READ_LINES,
  MAX_SEARCH_FILES_SCANNED,
  MAX_SEARCH_MATCHES,
  MAX_SUMMARY_FILES,
  getAuthorizedProjects,
  isBinaryBuffer,
  isExcludedDir,
  isExcludedFile,
  isSupportedTextFile,
  resolveWithinRoot,
} from '@/lib/workspace/policy';

export const revalidate = 0;

function requireProject(projectName: string | null) {
  const projects = getAuthorizedProjects();
  if (projects.length === 0) {
    return {
      error: NextResponse.json(
        {
          error:
            'No project folders are currently authorized. Set JARVIS_PROJECT_ROOTS to enable read-only project inspection.',
          projects: [],
        },
        { status: 403 }
      ),
    };
  }

  if (!projectName) {
    return { project: projects[0], projects };
  }
  const match = projects.find((p) => p.name === projectName.trim().toLowerCase());
  if (!match) {
    return {
      error: NextResponse.json({ error: `Unknown project "${projectName}".` }, { status: 404 }),
    };
  }
  return { project: match, projects };
}

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1';
}

function isLocalBrowserRequest(req: Request): boolean {
  const hostHeader = req.headers.get('host');
  if (!hostHeader) return false;

  try {
    const requestUrl = new URL(req.url);
    const requestHost = new URL(`${requestUrl.protocol}//${hostHeader}`);
    if (!isLoopbackHost(requestHost.hostname)) return false;

    const fetchSite = req.headers.get('sec-fetch-site');
    if (fetchSite && fetchSite !== 'same-origin') return false;

    const originHeader = req.headers.get('origin');
    if (originHeader) {
      const originUrl = new URL(originHeader);
      return isLoopbackHost(originUrl.hostname) && originUrl.origin === requestUrl.origin;
    }

    // Same-origin browser GET requests may omit Origin; require Fetch Metadata in that case.
    return fetchSite === 'same-origin';
  } catch {
    return false;
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const action = (searchParams.get('action') || 'projects').trim().toLowerCase();
  // Filesystem inspection is opt-in and restricted to same-origin loopback browser requests.
  if (process.env.JARVIS_PROJECTS_ENABLED !== '1' || !isLocalBrowserRequest(req)) {
    return NextResponse.json(
      {
        error:
          'Read-only project inspection is disabled or this request is not from the local Vex browser.',
        projects: [],
      },
      {
        status: 403,
        headers: {
          'Cache-Control': 'no-store',
          Vary: 'Origin',
        },
      }
    );
  }

  if (action === 'projects') {
    const projects = getAuthorizedProjects().map((p) => ({ name: p.name }));
    return NextResponse.json({ projects, enabled: true });
  }

  const resolvedProject = requireProject(searchParams.get('project'));
  if ('error' in resolvedProject) {
    return resolvedProject.error;
  }
  const { project } = resolvedProject;

  try {
    if (action === 'summary') {
      const topLevel: string[] = [];
      const entries = fs.readdirSync(project.root, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory() && isExcludedDir(entry.name)) continue;
        if (entry.isFile() && isExcludedFile(entry.name)) continue;
        topLevel.push(entry.isDirectory() ? `${entry.name}/` : entry.name);
      }
      topLevel.sort((a, b) => a.localeCompare(b));

      const extCounts = new Map<string, number>();
      let totalFiles = 0;
      let truncated = false;

      const walk = (dir: string) => {
        if (truncated) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.isSymbolicLink()) continue;
          if (entry.isDirectory()) {
            if (!isExcludedDir(entry.name)) walk(path.join(dir, entry.name));
            continue;
          }
          if (!entry.isFile() || isExcludedFile(entry.name)) continue;
          totalFiles += 1;
          const ext = path.extname(entry.name).toLowerCase() || entry.name;
          extCounts.set(ext, (extCounts.get(ext) ?? 0) + 1);
          if (totalFiles >= MAX_SUMMARY_FILES) {
            truncated = true;
            return;
          }
        }
      };
      walk(project.root);

      const extensionCounts = Array.from(extCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12);

      return NextResponse.json({
        project: project.name,
        totalFiles,
        truncated,
        topLevel: topLevel.slice(0, 40),
        extensionCounts,
      });
    }

    if (action === 'list') {
      const subpath = searchParams.get('path') || '';
      const targetDir = resolveWithinRoot(project.root, subpath);
      const stat = fs.statSync(targetDir);
      if (!stat.isDirectory()) {
        return NextResponse.json({ error: 'Path is not a directory.' }, { status: 400 });
      }
      const items: { path: string; isDir: boolean; readable: boolean }[] = [];
      for (const entry of fs.readdirSync(targetDir, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory() && isExcludedDir(entry.name)) continue;
        if (entry.isFile() && isExcludedFile(entry.name)) continue;
        const full = path.join(targetDir, entry.name);
        const rel = path.relative(project.root, full).split(path.sep).join('/');
        items.push({
          path: rel,
          isDir: entry.isDirectory(),
          readable: entry.isFile() && isSupportedTextFile(full),
        });
        if (items.length >= MAX_FILES_LISTED) break;
      }
      items.sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.path.localeCompare(b.path));
      return NextResponse.json({
        project: project.name,
        subpath: subpath.replaceAll('\\', '/'),
        entries: items,
        truncated: items.length >= MAX_FILES_LISTED,
      });
    }

    if (action === 'read') {
      const filePath = searchParams.get('path') || '';
      if (!filePath.trim()) {
        return NextResponse.json({ error: 'A file path is required.' }, { status: 400 });
      }
      const resolvedFile = resolveWithinRoot(project.root, filePath);
      const stat = fs.statSync(resolvedFile);
      if (!stat.isFile()) {
        return NextResponse.json({ error: 'Path is not a regular file.' }, { status: 400 });
      }
      if (!isSupportedTextFile(resolvedFile)) {
        return NextResponse.json(
          { error: 'File type is not permitted for read-only inspection.' },
          { status: 403 }
        );
      }
      if (stat.size > MAX_FILE_BYTES) {
        return NextResponse.json({ error: 'File exceeds read size limit.' }, { status: 413 });
      }
      const raw = fs.readFileSync(resolvedFile);
      if (isBinaryBuffer(raw)) {
        return NextResponse.json(
          { error: 'Binary files cannot be displayed as text.' },
          { status: 400 }
        );
      }

      const startParam = Number.parseInt(searchParams.get('start') || '1', 10);
      const start = Number.isFinite(startParam) && startParam >= 1 ? startParam : 1;
      const lines = raw.toString('utf8').split(/\r?\n/);
      const end = Math.min(lines.length, start + MAX_READ_LINES - 1);
      const slice = lines.slice(start - 1, end);
      const rel = path.relative(project.root, resolvedFile).split(path.sep).join('/');

      return NextResponse.json({
        project: project.name,
        path: rel,
        startLine: start,
        endLine: end,
        totalLines: lines.length,
        truncated: end < lines.length,
        content: slice.join('\n'),
      });
    }

    if (action === 'search') {
      const query = (searchParams.get('q') || '').trim();
      if (!query) {
        return NextResponse.json({ error: 'A search query is required.' }, { status: 400 });
      }
      const needle = query.toLowerCase();
      const matches: { path: string; line: number; text: string }[] = [];
      let scanned = 0;
      let truncated = false;

      const walk = (dir: string) => {
        if (truncated) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.isSymbolicLink()) continue;
          if (entry.isDirectory()) {
            if (!isExcludedDir(entry.name)) walk(path.join(dir, entry.name));
            continue;
          }
          if (!entry.isFile() || isExcludedFile(entry.name)) continue;
          const full = path.join(dir, entry.name);
          if (!isSupportedTextFile(full)) continue;
          if (scanned >= MAX_SEARCH_FILES_SCANNED) {
            truncated = true;
            return;
          }
          try {
            const stat = fs.statSync(full);
            if (stat.size > MAX_FILE_BYTES) continue;
            const buf = fs.readFileSync(full);
            if (isBinaryBuffer(buf)) continue;
            scanned += 1;
            const rel = path.relative(project.root, full).split(path.sep).join('/');
            const lines = buf.toString('utf8').split(/\r?\n/);
            for (let i = 0; i < lines.length; i += 1) {
              if (lines[i].toLowerCase().includes(needle)) {
                matches.push({
                  path: rel,
                  line: i + 1,
                  text: lines[i].trim().slice(0, 160),
                });
                if (matches.length >= MAX_SEARCH_MATCHES) {
                  truncated = true;
                  return;
                }
              }
            }
          } catch {
            // Skip unreadable file.
          }
        }
      };
      walk(project.root);

      return NextResponse.json({
        project: project.name,
        query,
        matches,
        scanned,
        truncated,
      });
    }

    return NextResponse.json({ error: `Unknown workspace action "${action}".` }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Workspace request failed.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
