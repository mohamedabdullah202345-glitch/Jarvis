'use client';

import React, { useState } from 'react';
import { useTheme } from 'next-themes';
import { ConnectionState, Track } from 'livekit-client';
import { toast } from 'sonner';
import {
  useAgent,
  useConnectionState,
  useSessionContext,
  useSessionMessages,
  useTracks,
} from '@livekit/components-react';
import { AgentChatTranscript } from '@/components/agents-ui/agent-chat-transcript';
import { AgentControlBar } from '@/components/agents-ui/agent-control-bar';
import { AudioVisualizer } from '@/components/agents-ui/blocks/agent-session-view-01/components/audio-visualizer';
import { TileLayout } from '@/components/agents-ui/blocks/agent-session-view-01/components/tile-view';
import { VrmAvatar } from '@/components/avatar/vrm-avatar';
import { Button } from '@/components/ui/button';
import type { VexPreferences } from '@/lib/vex/preferences';
import { getConnectionStatusMessage, normalizeAvatarState } from '@/lib/vrm/types';

export interface AssistantViewProps {
  preferences: VexPreferences;
  isVideoInputSupported: boolean;
}

export function AssistantView({ preferences, isVideoInputSupported }: AssistantViewProps) {
  const session = useSessionContext();
  const { isConnected, start, end } = session;
  const { messages } = useSessionMessages(session);
  const { state: agentState } = useAgent();
  const connectionState = useConnectionState();
  const { resolvedTheme } = useTheme();
  const [isChatOpen, setIsChatOpen] = useState(true);
  const [isStarting, setIsStarting] = useState(false);

  const [screenShareTrack] = useTracks([Track.Source.ScreenShare]);
  const isReconnecting =
    connectionState === ConnectionState.Reconnecting ||
    connectionState === ConnectionState.SignalReconnecting;
  const avatarState = normalizeAvatarState(agentState);
  const statusMessage = getConnectionStatusMessage(connectionState, avatarState);

  const handleStart = async () => {
    setIsStarting(true);
    try {
      await start();
    } catch (error) {
      toast.error('Could not start assistant session', {
        description:
          error instanceof Error && error.message
            ? error.message
            : 'Check your LiveKit credentials and running Python agent.',
      });
    } finally {
      setIsStarting(false);
    }
  };

  if (!isConnected) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center px-4 pt-16 pb-24 text-center md:pr-8 md:pb-10 md:pl-[104px]">
        <div className="vex-glass flex max-w-md flex-col items-center gap-5 rounded-2xl p-8">
          <div className="bg-background/80 border-border flex size-36 items-center justify-center rounded-full border">
            <VrmAvatar
              modelUrl={preferences.vrmModelUrl}
              isCompact={true}
              className="size-full"
              fallback={
                <AudioVisualizer
                  themeMode={resolvedTheme === 'dark' ? 'dark' : 'light'}
                  isChatOpen={false}
                  audioVisualizerType={preferences.visualizerStyle}
                  audioVisualizerColor={preferences.visualizerColor}
                  className="size-28"
                />
              }
            />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-foreground text-2xl font-semibold tracking-tight">Assistant</h1>
            <p className="text-muted-foreground text-sm leading-6">
              Start a LiveKit session for real-time voice, text chat, microphone, camera, and
              browser-mediated screen sharing.
            </p>
          </div>
          <Button
            size="lg"
            disabled={isStarting}
            aria-busy={isStarting}
            onClick={() => void handleStart()}
            className="w-full rounded-full font-mono text-xs font-bold tracking-wider uppercase"
          >
            {isStarting ? 'Connecting…' : 'Start session'}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <section
      aria-label="Assistant session"
      className="relative flex h-svh flex-col overflow-hidden pt-14 pb-20 md:pr-6 md:pb-6 md:pl-[100px]"
    >
      {isReconnecting && (
        <div role="status" aria-live="polite" className="mb-2 flex justify-center px-4">
          <span className="vex-glass text-foreground rounded-full px-3 py-1 font-mono text-[11px] font-medium">
            Connection interrupted — reconnecting…
          </span>
        </div>
      )}

      <div className="relative flex-1 overflow-hidden">
        {isChatOpen && (
          <div className="absolute inset-x-0 top-0 bottom-[132px] overflow-hidden md:bottom-[150px]">
            <AgentChatTranscript
              agentState={agentState}
              messages={messages}
              className="mx-auto max-w-2xl **:data-[slot=message-scroller-content]:p-4 **:data-[slot=message-scroller-content]:pt-28! md:**:data-[slot=message-scroller-content]:p-6"
            />
          </div>
        )}

        <TileLayout
          isChatOpen={isChatOpen}
          themeMode={resolvedTheme === 'dark' ? 'dark' : 'light'}
          audioVisualizerType={preferences.visualizerStyle}
          audioVisualizerColor={preferences.visualizerColor}
        />

        <div className="absolute inset-x-3 bottom-0 z-30 md:inset-x-8">
          <p className="text-muted-foreground mx-auto mb-2 max-w-2xl text-center text-xs font-medium">
            {statusMessage}
            {screenShareTrack && !screenShareTrack.publication.isMuted
              ? ' · Screen share active'
              : ''}
          </p>
          <div className="mx-auto max-w-2xl">
            <AgentControlBar
              variant="livekit"
              controls={{
                leave: true,
                microphone: true,
                chat: true,
                camera: isVideoInputSupported,
                screenShare: isVideoInputSupported,
              }}
              isChatOpen={isChatOpen}
              isConnected={isConnected}
              onDisconnect={end}
              onIsChatOpenChange={setIsChatOpen}
              onDeviceError={({ source, error }) => {
                toast.error(`Could not access ${source}`, {
                  description: error.message || 'Check browser permissions and try again.',
                });
              }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
