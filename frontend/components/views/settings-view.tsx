'use client';

import React from 'react';
import { useTheme } from 'next-themes';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/shadcn/utils';
import type { PresenceMode, VexPreferences, VisualizerStyle } from '@/lib/vex/preferences';

export interface SettingsViewProps {
  preferences: VexPreferences;
  onUpdatePreferences: (patch: Partial<VexPreferences>) => void;
  onResetPreferences: () => void;
}

const THEMES = ['dark', 'light', 'system'] as const;
const STYLES: readonly VisualizerStyle[] = ['grid', 'aura', 'wave', 'radial', 'bar'];

export function SettingsView({
  preferences,
  onUpdatePreferences,
  onResetPreferences,
}: SettingsViewProps) {
  const { theme, setTheme } = useTheme();

  return (
    <div className="min-h-svh px-4 pt-16 pb-24 md:pr-8 md:pb-10 md:pl-[104px]">
      <header className="mb-6 max-w-2xl">
        <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
          Settings
        </h1>
        <p className="text-muted-foreground mt-1 text-sm leading-6">
          Browser-local appearance and avatar preferences. These are kept strictly separate from
          backend SQLite memory and server credentials.
        </p>
      </header>

      <div className="max-w-3xl space-y-5">
        <section className="vex-glass space-y-3 rounded-2xl p-5">
          <h2 className="text-foreground text-sm font-semibold">Appearance</h2>
          <div className="flex flex-wrap gap-2">
            {THEMES.map((mode) => {
              const active = theme === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTheme(mode)}
                  className={cn(
                    'rounded-lg border px-4 py-2 text-xs font-medium capitalize transition-colors',
                    active
                      ? 'border-vex-cyan/50 bg-vex-cyan/15 text-foreground'
                      : 'border-border bg-card/50 text-muted-foreground hover:text-foreground'
                  )}
                >
                  {mode}
                </button>
              );
            })}
          </div>
        </section>

        <section className="vex-glass space-y-4 rounded-2xl p-5">
          <h2 className="text-foreground text-sm font-semibold">Avatar &amp; Visualizer</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <p className="text-muted-foreground mb-2 text-xs">Presence mode</p>
              <div className="flex gap-2">
                {(['character', 'orb'] as PresenceMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={preferences.presenceMode === mode}
                    onClick={() => onUpdatePreferences({ presenceMode: mode })}
                    className={cn(
                      'rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition-colors',
                      preferences.presenceMode === mode
                        ? 'border-vex-cyan/50 bg-vex-cyan/15 text-foreground'
                        : 'border-border bg-card/50 text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-muted-foreground mb-2 text-xs">Visualizer style</p>
              <div className="flex flex-wrap gap-1.5">
                {STYLES.map((style) => (
                  <button
                    key={style}
                    type="button"
                    aria-pressed={preferences.visualizerStyle === style}
                    onClick={() => onUpdatePreferences({ visualizerStyle: style })}
                    className={cn(
                      'rounded-lg border px-2.5 py-1 text-xs font-medium capitalize transition-colors',
                      preferences.visualizerStyle === style
                        ? 'border-vex-cyan/50 bg-vex-cyan/15 text-foreground'
                        : 'border-border bg-card/50 text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {style}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onResetPreferences}>
            Reset frontend preferences
          </Button>
        </section>

        <section className="vex-glass space-y-2 rounded-2xl p-5">
          <h2 className="text-foreground text-sm font-semibold">Audio &amp; Media Devices</h2>
          <p className="text-muted-foreground text-xs leading-5">
            Microphone and camera device selections are persisted locally by LiveKit inside your
            active session control bar on the Assistant screen.
          </p>
        </section>

        <section className="vex-glass space-y-2 rounded-2xl p-5">
          <h2 className="text-foreground text-sm font-semibold">Backend Persistent Memory</h2>
          <p className="text-muted-foreground text-xs leading-5">
            Long-term memory is stored in the Python backend&apos;s SQLite database (default{' '}
            <code className="bg-muted rounded px-1 font-mono text-[11px]">~/.jarvis/memory.db</code>
            ). Every save, update, or deletion requires explicit confirmation in the web UI during
            an active voice session.
          </p>
        </section>
      </div>
    </div>
  );
}
