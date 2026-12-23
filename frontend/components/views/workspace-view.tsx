'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { FileCode2, Folder, FolderLock, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ProjectSummary {
  project: string;
  totalFiles: number;
  truncated: boolean;
  topLevel: string[];
  extensionCounts: [string, number][];
}

interface ListEntry {
  path: string;
  isDir: boolean;
  readable: boolean;
}

interface FileReadPayload {
  project: string;
  path: string;
  startLine: number;
  endLine: number;
  totalLines: number;
  truncated: boolean;
  content: string;
}

interface SearchMatch {
  path: string;
  line: number;
  text: string;
}

export function WorkspaceView() {
  const [projects, setProjects] = useState<{ name: string }[]>([]);
  const [selectedProject, setSelectedProject] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [summary, setSummary] = useState<ProjectSummary | null>(null);
  const [currentDir, setCurrentDir] = useState('');
  const [entries, setEntries] = useState<ListEntry[]>([]);
  const [fileView, setFileView] = useState<FileReadPayload | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([]);
  const [searching, setSearching] = useState(false);

  const loadDirectory = useCallback(async (project: string, dir: string) => {
    const res = await fetch(
      `/api/workspace?action=list&project=${encodeURIComponent(project)}&path=${encodeURIComponent(dir)}`
    );
    const data = (await res.json()) as { entries?: ListEntry[]; error?: string };
    if (!res.ok) throw new Error(data.error || 'Could not list directory.');
    setCurrentDir(dir);
    setEntries(data.entries ?? []);
  }, []);

  const loadProject = useCallback(
    async (project: string) => {
      setError(null);
      setFileView(null);
      setSearchMatches([]);
      try {
        const [sumRes] = await Promise.all([
          fetch(`/api/workspace?action=summary&project=${encodeURIComponent(project)}`),
          loadDirectory(project, ''),
        ]);
        const sumData = (await sumRes.json()) as ProjectSummary & { error?: string };
        if (!sumRes.ok) throw new Error(sumData.error || 'Could not summarize project.');
        setSummary(sumData);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load project.');
      }
    },
    [loadDirectory]
  );

  useEffect(() => {
    let active = true;
    const init = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/workspace?action=projects');
        const data = (await res.json()) as { projects?: { name: string }[]; error?: string };
        if (!active) return;
        if (!res.ok) {
          setError(data.error || 'Workspace is unavailable.');
          return;
        }
        const list = data.projects ?? [];
        setProjects(list);
        if (list.length > 0) {
          setSelectedProject(list[0].name);
          await loadProject(list[0].name);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Could not reach workspace API.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [loadProject]);

  const handleOpenFile = async (filePath: string) => {
    if (!selectedProject) return;
    setError(null);
    try {
      const res = await fetch(
        `/api/workspace?action=read&project=${encodeURIComponent(selectedProject)}&path=${encodeURIComponent(filePath)}`
      );
      const data = (await res.json()) as FileReadPayload & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not read file.');
      setFileView(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read file.');
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || !searchQuery.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/workspace?action=search&project=${encodeURIComponent(selectedProject)}&q=${encodeURIComponent(searchQuery.trim())}`
      );
      const data = (await res.json()) as { matches?: SearchMatch[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Search failed.');
      setSearchMatches(data.matches ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  };

  const parentDir = currentDir.includes('/')
    ? currentDir.slice(0, currentDir.lastIndexOf('/'))
    : '';

  return (
    <div className="min-h-svh px-4 pt-16 pb-24 md:pr-8 md:pb-10 md:pl-[104px]">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            Workspace
          </h1>
          <p className="text-muted-foreground mt-1 text-sm leading-6">
            Strictly read-only inspection over folders explicitly authorized via{' '}
            <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-[11px]">
              JARVIS_PROJECT_ROOTS
            </code>
            .
          </p>
        </div>

        {projects.length > 0 && (
          <select
            aria-label="Select authorized project"
            value={selectedProject}
            onChange={(e) => {
              setSelectedProject(e.target.value);
              void loadProject(e.target.value);
            }}
            className="bg-card border-input text-foreground rounded-lg border px-3 py-2 text-xs font-medium"
          >
            {projects.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        )}
      </header>

      {error && (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/10 text-foreground mb-5 rounded-xl border px-4 py-3 text-xs"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="vex-glass text-muted-foreground rounded-2xl p-8 text-center text-sm">
          Checking authorized project folders…
        </div>
      ) : projects.length === 0 ? (
        <div className="vex-glass flex max-w-xl flex-col items-start gap-3 rounded-2xl p-8">
          <FolderLock className="text-vex-cyan size-8" strokeWidth={1.75} aria-hidden="true" />
          <h2 className="text-foreground text-base font-semibold">No authorized folders</h2>
          <p className="text-muted-foreground text-sm leading-6">
            Workspace fails closed when no project roots are authorized. Set{' '}
            <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-[11px]">
              JARVIS_PROJECT_ROOTS
            </code>{' '}
            to one or more local directories to browse, read, and search files safely.
          </p>
        </div>
      ) : (
        <div className="grid max-w-6xl grid-cols-1 gap-5 lg:grid-cols-[300px_1fr]">
          {/* Sidebar: Summary + Directory Listing */}
          <div className="space-y-4">
            {summary && (
              <section className="vex-glass rounded-2xl p-4">
                <h2 className="text-foreground text-xs font-semibold tracking-wider uppercase">
                  Overview
                </h2>
                <p className="text-muted-foreground mt-1 text-xs">
                  {summary.totalFiles} files indexed{summary.truncated ? ' (capped)' : ''}
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {summary.extensionCounts.slice(0, 6).map(([ext, count]) => (
                    <span
                      key={ext}
                      className="bg-muted text-muted-foreground rounded px-2 py-0.5 font-mono text-[10px]"
                    >
                      {ext}: {count}
                    </span>
                  ))}
                </div>
              </section>
            )}

            <section className="vex-glass rounded-2xl p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="text-foreground truncate text-xs font-semibold tracking-wider uppercase">
                  {currentDir || '/'}
                </h2>
                {currentDir && (
                  <button
                    type="button"
                    onClick={() => void loadDirectory(selectedProject, parentDir)}
                    className="text-vex-cyan text-[11px] hover:underline"
                  >
                    Up
                  </button>
                )}
              </div>
              <ul className="max-h-80 space-y-1 overflow-auto">
                {entries.map((entry) => (
                  <li key={entry.path}>
                    <button
                      type="button"
                      disabled={!entry.isDir && !entry.readable}
                      onClick={() => {
                        if (entry.isDir) {
                          void loadDirectory(selectedProject, entry.path);
                        } else {
                          void handleOpenFile(entry.path);
                        }
                      }}
                      className="hover:bg-foreground/[0.06] flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors disabled:opacity-45"
                    >
                      {entry.isDir ? (
                        <Folder className="text-vex-cyan size-3.5 shrink-0" strokeWidth={1.75} />
                      ) : (
                        <FileCode2
                          className="text-muted-foreground size-3.5 shrink-0"
                          strokeWidth={1.75}
                        />
                      )}
                      <span className="truncate">{entry.path.split('/').pop()}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {/* Main pane: Search + File Reader */}
          <div className="space-y-4">
            <form
              onSubmit={(e) => void handleSearch(e)}
              className="vex-glass flex gap-2 rounded-2xl p-3"
            >
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search code in authorized project…"
                className="bg-background/80 border-input text-foreground flex-1 rounded-lg border px-3 py-2 text-xs focus-visible:ring-2 focus-visible:outline-none"
              />
              <Button type="submit" size="sm" disabled={searching}>
                <Search className="mr-1.5 size-3.5" strokeWidth={1.75} aria-hidden="true" />
                {searching ? 'Searching…' : 'Search'}
              </Button>
            </form>

            {searchMatches.length > 0 && (
              <section className="vex-glass rounded-2xl p-4">
                <h2 className="text-foreground mb-2 text-xs font-semibold tracking-wider uppercase">
                  Matches ({searchMatches.length})
                </h2>
                <ul className="max-h-56 space-y-1.5 overflow-auto">
                  {searchMatches.map((m, i) => (
                    <li key={`${m.path}-${m.line}-${i}`}>
                      <button
                        type="button"
                        onClick={() => void handleOpenFile(m.path)}
                        className="hover:bg-foreground/[0.06] w-full rounded-lg px-2 py-1 text-left transition-colors"
                      >
                        <span className="text-vex-cyan font-mono text-[11px]">
                          {m.path}:{m.line}
                        </span>
                        <p className="text-muted-foreground truncate font-mono text-[11px]">
                          {m.text}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="vex-glass rounded-2xl p-4">
              {fileView ? (
                <>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-foreground font-mono text-xs font-medium">
                      {fileView.path}
                    </span>
                    <span className="text-muted-foreground font-mono text-[11px]">
                      Lines {fileView.startLine}–{fileView.endLine} of {fileView.totalLines}
                      {fileView.truncated ? ' (truncated)' : ''}
                    </span>
                  </div>
                  <pre className="bg-background/85 border-border max-h-[520px] overflow-auto rounded-lg border p-3 font-mono text-[11px] leading-5">
                    {fileView.content}
                  </pre>
                </>
              ) : (
                <p className="text-muted-foreground py-12 text-center text-xs">
                  Select a supported text file from the list or search results to inspect it
                  read-only.
                </p>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
