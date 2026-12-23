'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { BookmarkPlus, ExternalLink, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  type UserResource,
  createResource,
  loadUserResources,
  saveUserResources,
} from '@/lib/resources/store';

export function ResourcesView() {
  const [resources, setResources] = useState<UserResource[]>([]);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [category, setCategory] = useState('General');
  const [filter, setFilter] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setResources(loadUserResources());
  }, []);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return resources;
    return resources.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.url.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
    );
  }, [filter, resources]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createResource(title, url, category);
    if (!res.ok) {
      setFormError(res.error);
      return;
    }
    const next = [res.resource, ...resources];
    setResources(next);
    saveUserResources(next);
    setTitle('');
    setUrl('');
    setFormError(null);
  };

  const handleDelete = (id: string) => {
    const next = resources.filter((r) => r.id !== id);
    setResources(next);
    saveUserResources(next);
  };

  return (
    <div className="min-h-svh px-4 pt-16 pb-24 md:pr-8 md:pb-10 md:pl-[104px]">
      <header className="mb-6 max-w-2xl">
        <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
          Resources
        </h1>
        <p className="text-muted-foreground mt-1 text-sm leading-6">
          Your saved links and references, stored locally in this browser (separate from backend
          SQLite memory).
        </p>
      </header>

      <div className="max-w-4xl space-y-5">
        <form onSubmit={handleAdd} className="vex-glass space-y-3 rounded-2xl p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title"
              aria-label="Resource title"
              className="bg-background/80 border-input text-foreground rounded-lg border px-3 py-2 text-xs focus-visible:ring-2 focus-visible:outline-none"
            />
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com"
              aria-label="Resource URL"
              className="bg-background/80 border-input text-foreground rounded-lg border px-3 py-2 font-mono text-xs focus-visible:ring-2 focus-visible:outline-none"
            />
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Category"
              aria-label="Resource category"
              className="bg-background/80 border-input text-foreground rounded-lg border px-3 py-2 text-xs focus-visible:ring-2 focus-visible:outline-none"
            />
          </div>
          {formError && <p className="text-destructive text-xs">{formError}</p>}
          <Button type="submit" size="sm">
            <BookmarkPlus className="mr-1.5 size-4" strokeWidth={1.75} aria-hidden="true" />
            Save resource
          </Button>
        </form>

        {resources.length > 0 && (
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter saved resources…"
            aria-label="Filter resources"
            className="bg-card border-input text-foreground w-full max-w-sm rounded-lg border px-3 py-2 text-xs focus-visible:ring-2 focus-visible:outline-none"
          />
        )}

        {filtered.length === 0 ? (
          <div className="vex-glass text-muted-foreground rounded-2xl p-8 text-center text-sm">
            {resources.length === 0
              ? 'No resources saved yet. Add a link above to build your personal list.'
              : 'No resources match your filter.'}
          </div>
        ) : (
          <ul className="space-y-2.5">
            {filtered.map((item) => (
              <li
                key={item.id}
                className="vex-glass flex items-center justify-between gap-3 rounded-xl px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-foreground truncate text-sm font-medium">
                      {item.title}
                    </span>
                    <span className="bg-muted text-muted-foreground shrink-0 rounded px-2 py-0.5 text-[10px]">
                      {item.category}
                    </span>
                  </div>
                  <p className="text-muted-foreground truncate font-mono text-[11px]">{item.url}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open ${item.title}`}
                    className="hover:bg-foreground/[0.08] text-muted-foreground hover:text-foreground rounded-lg p-2 transition-colors"
                  >
                    <ExternalLink className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    aria-label={`Delete ${item.title}`}
                    onClick={() => handleDelete(item.id)}
                    className="hover:bg-destructive/15 text-muted-foreground hover:text-destructive rounded-lg p-2 transition-colors"
                  >
                    <Trash2 className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
