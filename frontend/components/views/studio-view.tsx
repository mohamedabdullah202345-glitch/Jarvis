'use client';

import React, { useState } from 'react';
import { useTheme } from 'next-themes';
import { AudioVisualizer } from '@/components/agents-ui/blocks/agent-session-view-01/components/audio-visualizer';
import { VrmAvatar } from '@/components/avatar/vrm-avatar';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/shadcn/utils';
import type { PresenceMode, VexPreferences, VisualizerStyle } from '@/lib/vex/preferences';
import { DEFAULT_VRM_MODEL_URL } from '@/lib/vrm/types';

export interface StudioViewProps {
  preferences: VexPreferences;
  onUpdatePreferences: (patch: Partial<VexPreferences>) => void;
}

const VISUALIZER_STYLES: readonly VisualizerStyle[] = ['grid', 'aura', 'wave', 'radial', 'bar'];
const ACCENT_PRESETS: readonly `#${string}`[] = [
  '#06B6D4',
  '#2563EB',
  '#38BDF8',
  '#52A382',
  '#C79A4B',
];

export function StudioView({ preferences, onUpdatePreferences }: StudioViewProps) {
  const { resolvedTheme } = useTheme();
  const [modelInput, setModelInput] = useState(preferences.vrmModelUrl);
  const [modelNote, setModelNote] = useState<string | null>(null);

  const handleApplyModel = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = modelInput.trim() || DEFAULT_VRM_MODEL_URL;
    if (
      !cleaned.startsWith('/') &&
      !cleaned.startsWith('http://') &&
      !cleaned.startsWith('https://')
    ) {
      setModelNote('Enter a local path (e.g. /models/avatar.vrm) or an http/https URL.');
      return;
    }
    setModelNote(null);
    onUpdatePreferences({ vrmModelUrl: cleaned });
  };

  return (
    <div className="min-h-svh px-4 pt-16 pb-24 md:pr-8 md:pb-10 md:pl-[104px]">
      <header className="mb-6 max-w-2xl">
        <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
          Studio
        </h1>
        <p className="text-muted-foreground mt-1 text-sm leading-6">
          Configure Vex&apos;s presence mode, VRM model path, and audio visualizer appearance.
          Changes are saved locally in your browser.
        </p>
      </header>

      <div className="grid max-w-5xl grid-cols-1 gap-6 lg:grid-cols-[1.2fr_1fr]">
        {/* Live Preview Stage */}
        <section
          aria-label="Avatar preview"
          className="vex-glass flex min-h-[360px] flex-col items-center justify-center rounded-2xl p-6"
        >
          <div className="relative flex size-64 items-center justify-center rounded-full border border-white/10 bg-black/25 sm:size-72">
            {preferences.presenceMode === 'character' ? (
              <VrmAvatar
                modelUrl={preferences.vrmModelUrl}
                isCompact={false}
                className="size-full"
                fallback={
                  <AudioVisualizer
                    themeMode={resolvedTheme === 'dark' ? 'dark' : 'light'}
                    isChatOpen={false}
                    audioVisualizerType={preferences.visualizerStyle}
                    audioVisualizerColor={preferences.visualizerColor}
                    className="size-56"
                  />
                }
              />
            ) : (
              <AudioVisualizer
                themeMode={resolvedTheme === 'dark' ? 'dark' : 'light'}
                isChatOpen={false}
                audioVisualizerType={preferences.visualizerStyle}
                audioVisualizerColor={preferences.visualizerColor}
                className="size-60"
              />
            )}
          </div>
          <p className="text-muted-foreground mt-8 text-center text-xs leading-5">
            No final character model is bundled. Place a `.vrm` file in{' '}
            <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-[11px]">
              frontend/public/models/
            </code>{' '}
            to enable 3D rendering.
          </p>
        </section>

        {/* Functional Controls */}
        <section aria-label="Studio controls" className="vex-glass space-y-6 rounded-2xl p-6">
          <div>
            <h2 className="text-foreground text-sm font-semibold">Presence mode</h2>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              {(['character', 'orb'] as PresenceMode[]).map((mode) => {
                const active = preferences.presenceMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdatePreferences({ presenceMode: mode })}
                    className={cn(
                      'rounded-xl border px-3 py-2 text-xs font-medium capitalize transition-colors',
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
          </div>

          <form onSubmit={handleApplyModel} className="space-y-2.5">
            <label htmlFor="vrm-model-url" className="text-foreground block text-sm font-semibold">
              VRM model URL
            </label>
            <input
              id="vrm-model-url"
              type="text"
              value={modelInput}
              onChange={(e) => setModelInput(e.target.value)}
              placeholder="/models/avatar.vrm"
              className="bg-background/80 border-input text-foreground w-full rounded-lg border px-3 py-2 font-mono text-xs focus-visible:ring-2 focus-visible:outline-none"
            />
            {modelNote && <p className="text-destructive text-xs">{modelNote}</p>}
            <div className="flex gap-2">
              <Button type="submit" size="sm">
                Load path
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setModelInput(DEFAULT_VRM_MODEL_URL);
                  setModelNote(null);
                  onUpdatePreferences({ vrmModelUrl: DEFAULT_VRM_MODEL_URL });
                }}
              >
                Reset default
              </Button>
            </div>
          </form>

          <div>
            <h2 className="text-foreground text-sm font-semibold">Visualizer style</h2>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {VISUALIZER_STYLES.map((style) => {
                const active = preferences.visualizerStyle === style;
                return (
                  <button
                    key={style}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdatePreferences({ visualizerStyle: style })}
                    className={cn(
                      'rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition-colors',
                      active
                        ? 'border-vex-cyan/50 bg-vex-cyan/15 text-foreground'
                        : 'border-border bg-card/50 text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {style}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <h2 className="text-foreground text-sm font-semibold">Accent color</h2>
            <div className="mt-2.5 flex flex-wrap gap-2.5">
              {ACCENT_PRESETS.map((hex) => {
                const active = preferences.visualizerColor.toLowerCase() === hex.toLowerCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Use color ${hex}`}
                    aria-pressed={active}
                    onClick={() => onUpdatePreferences({ visualizerColor: hex })}
                    style={{ backgroundColor: hex }}
                    className={cn(
                      'size-8 rounded-full border-2 transition-transform hover:scale-105',
                      active ? 'border-foreground scale-110' : 'border-transparent'
                    )}
                  />
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
