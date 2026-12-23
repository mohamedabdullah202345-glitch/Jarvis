'use client';

import React, { useCallback, useState } from 'react';
import { useTheme } from 'next-themes';
import { Track } from 'livekit-client';
import { MonitorUp, Sparkles, Square, Volume2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  VideoTrack,
  useAgent,
  useConnectionState,
  useRoomContext,
  useSessionContext,
  useTracks,
} from '@livekit/components-react';
import { AudioVisualizer } from '@/components/agents-ui/blocks/agent-session-view-01/components/audio-visualizer';
import { VexLogoMark, type VexNavId } from '@/components/app/vex-nav-rail';
import { VrmAvatar } from '@/components/avatar/vrm-avatar';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/shadcn/utils';
import type { VexPreferences } from '@/lib/vex/preferences';
import {
  getAvatarStateLabel,
  getConnectionStatusMessage,
  normalizeAvatarState,
} from '@/lib/vrm/types';

export interface HomeViewProps {
  preferences: VexPreferences;
  onUpdatePreferences: (patch: Partial<VexPreferences>) => void;
  onNavigate: (view: VexNavId) => void;
  isVideoInputSupported: boolean;
}

export function HomeView({
  preferences,
  onUpdatePreferences,
  onNavigate,
  isVideoInputSupported,
}: HomeViewProps) {
  const { isConnected, start, end } = useSessionContext();
  const room = useRoomContext();
  const agent = useAgent();
  const connectionState = useConnectionState();
  const { resolvedTheme } = useTheme();
  const [isStarting, setIsStarting] = useState(false);

  const [screenShareTrack] = useTracks([Track.Source.ScreenShare]);
  const isScreenSharing = Boolean(screenShareTrack && !screenShareTrack.publication.isMuted);

  const avatarState = normalizeAvatarState(agent.state);
  const statusLabel = isConnected ? getAvatarStateLabel(avatarState) : 'Standby';
  const statusDetail = isConnected
    ? getConnectionStatusMessage(connectionState, avatarState)
    : 'Not connected — start a session to speak with Vex.';

  const handleStart = useCallback(async () => {
    setIsStarting(true);
    try {
      await start();
    } catch (error) {
      toast.error('Could not start session', {
        description:
          error instanceof Error && error.message
            ? error.message
            : 'Verify the LiveKit agent and backend credentials are running.',
      });
    } finally {
      setIsStarting(false);
    }
  }, [start]);

  const handleShareToggle = useCallback(async () => {
    if (!isConnected || !room) {
      toast.info('Start a voice session first', {
        description: 'Screen sharing publishes to your active LiveKit session.',
      });
      return;
    }
    try {
      await room.localParticipant.setScreenShareEnabled(!isScreenSharing);
    } catch (error) {
      toast.error('Screen sharing unavailable', {
        description:
          error instanceof Error && error.message
            ? error.message
            : 'Permission was denied or your browser blocked screen capture.',
      });
    }
  }, [isConnected, isScreenSharing, room]);

  const handleChangeWindow = useCallback(async () => {
    if (!isConnected || !room) return;
    try {
      // Browser getDisplayMedia always requires the user to choose the new source.
      await room.localParticipant.setScreenShareEnabled(false);
      await room.localParticipant.setScreenShareEnabled(true);
    } catch (error) {
      toast.error('Could not switch shared window', {
        description:
          error instanceof Error && error.message
            ? error.message
            : 'Screen selection was cancelled or denied.',
      });
    }
  }, [isConnected, room]);

  const visualizerFallback = (
    <AudioVisualizer
      themeMode={resolvedTheme === 'dark' ? 'dark' : 'light'}
      isChatOpen={false}
      audioVisualizerType={preferences.visualizerStyle}
      audioVisualizerColor={preferences.visualizerColor}
      className="size-[220px] sm:size-[260px]"
    />
  );

  return (
    <div className="relative flex min-h-svh flex-col px-4 pt-16 pb-24 md:pr-8 md:pb-10 md:pl-[104px]">
      {/* Ambient top status strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className={cn(
              'size-2 rounded-full',
              isConnected
                ? 'bg-vex-cyan shadow-[0_0_0_4px_rgba(6,182,212,0.16)]'
                : 'bg-muted-foreground/60'
            )}
          />
          <span className="text-foreground text-sm font-semibold tracking-tight">Vex</span>
          <span className="text-muted-foreground/50" aria-hidden="true">
            /
          </span>
          <span className="text-muted-foreground text-xs">{statusLabel}</span>
        </div>

        <div
          role="group"
          aria-label="Presence mode"
          className="vex-glass inline-flex items-center rounded-full p-0.5"
        >
          {(['character', 'orb'] as const).map((mode) => {
            const active = preferences.presenceMode === mode;
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdatePreferences({ presenceMode: mode })}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-medium capitalize transition-colors',
                  active
                    ? 'bg-secondary text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {mode}
              </button>
            );
          })}
        </div>
      </div>

      {/* Center Companion Stage */}
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-6 py-8 text-center">
        <div
          className={cn(
            'relative flex size-60 items-center justify-center rounded-full p-1 transition-all duration-300 sm:size-72',
            isConnected
              ? 'from-vex-cyan/55 via-vex-cyan/25 to-vex-cobalt/25 ring-vex-cyan/40 bg-gradient-to-b shadow-[0_0_52px_rgba(6,182,212,0.2)] ring-2'
              : 'bg-card/80 ring-border ring-1'
          )}
        >
          <div className="bg-background/90 flex size-full items-center justify-center overflow-hidden rounded-full">
            {preferences.presenceMode === 'character' ? (
              <VrmAvatar
                modelUrl={preferences.vrmModelUrl}
                isCompact={true}
                className="size-full"
                fallback={
                  isConnected ? (
                    visualizerFallback
                  ) : (
                    <div className="flex flex-col items-center gap-3 px-6">
                      <VexLogoMark className="size-12" />
                      <span className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
                        No VRM model loaded
                      </span>
                    </div>
                  )
                }
              />
            ) : isConnected ? (
              visualizerFallback
            ) : (
              <div
                aria-hidden="true"
                className="from-vex-cobalt/40 via-vex-cyan/30 to-background size-36 rounded-full bg-gradient-to-br blur-md sm:size-44"
              />
            )}
          </div>
        </div>

        <div className="space-y-2">
          <h1 className="text-foreground text-3xl font-semibold tracking-tight sm:text-4xl">
            {isConnected ? 'Vex is active' : 'Ready when you are'}
          </h1>
          <p className="text-muted-foreground mx-auto max-w-md text-sm leading-6 text-pretty">
            {statusDetail}
          </p>
        </div>

        {/* Primary Session Actions */}
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {!isConnected ? (
            <Button
              size="lg"
              disabled={isStarting}
              aria-busy={isStarting}
              onClick={() => void handleStart()}
              className="rounded-full px-7 font-mono text-xs font-bold tracking-wider uppercase"
            >
              <Volume2 className="mr-2 size-4" strokeWidth={1.75} aria-hidden="true" />
              {isStarting ? 'Connecting…' : 'Start voice session'}
            </Button>
          ) : (
            <>
              <Button
                size="lg"
                onClick={() => onNavigate('assistant')}
                className="rounded-full px-6 font-mono text-xs font-bold tracking-wider uppercase"
              >
                <Sparkles className="mr-2 size-4" strokeWidth={1.75} aria-hidden="true" />
                Open Assistant
              </Button>
              <Button
                size="lg"
                variant="outline"
                onClick={() => end()}
                className="rounded-full px-5 font-mono text-xs font-bold tracking-wider uppercase"
              >
                <Square className="mr-2 size-3.5" strokeWidth={1.75} aria-hidden="true" />
                End call
              </Button>
            </>
          )}

          {isVideoInputSupported && isConnected && (
            <Button
              size="lg"
              variant="outline"
              onClick={() => void handleShareToggle()}
              className="rounded-full px-5 text-xs font-medium"
            >
              <MonitorUp className="mr-2 size-4" strokeWidth={1.75} aria-hidden="true" />
              {isScreenSharing ? 'Stop sharing' : 'Share screen'}
            </Button>
          )}
        </div>

        {/* Subtle Quick Navigation */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
          {(
            [
              { id: 'assistant', label: 'Assistant' },
              { id: 'studio', label: 'Studio' },
              { id: 'workspace', label: 'Workspace' },
              { id: 'play-create', label: 'Play & Create' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className="border-border bg-card/60 text-muted-foreground hover:text-foreground hover:bg-secondary/70 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Screen Share Preview Card (shown only when actively sharing) */}
      {isScreenSharing && screenShareTrack && (
        <aside
          aria-label="Active screen share"
          className="vex-glass fixed right-4 bottom-20 z-30 w-72 rounded-2xl p-3 md:right-6 md:bottom-6"
        >
          <div className="mb-2 flex items-center gap-2">
            <span className="bg-vex-cyan size-2 rounded-full" aria-hidden="true" />
            <span className="text-foreground text-xs font-medium">Sharing screen</span>
          </div>
          <div className="border-border overflow-hidden rounded-lg border bg-black">
            <VideoTrack trackRef={screenShareTrack} className="aspect-video w-full object-cover" />
          </div>
          <div className="mt-2.5 flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleChangeWindow()}
              className="flex-1 text-xs"
            >
              Change window
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => void handleShareToggle()}
              className="flex-1 text-xs"
            >
              Stop
            </Button>
          </div>
        </aside>
      )}
    </div>
  );
}
