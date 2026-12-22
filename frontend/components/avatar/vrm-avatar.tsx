'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVoiceAssistant } from '@livekit/components-react';
import { cn } from '@/lib/shadcn/utils';
import {
  type VrmLoadStatus,
  getAvatarStateLabel,
  normalizeAvatarState,
  resolveVrmModelUrl,
} from '@/lib/vrm/types';
import { VrmAvatarController } from '@/lib/vrm/vrm-controller';

export interface VrmAvatarProps {
  /** Optional explicit model URL; defaults to NEXT_PUBLIC_VRM_MODEL_URL or /models/avatar.vrm. */
  modelUrl?: string;
  /** Compact mode used when the transcript chat drawer is open. */
  isCompact?: boolean;
  /** Fallback element rendered while loading, when the model is missing, or on error. */
  fallback: React.ReactNode;
  className?: string;
}

const STATE_DOT_CLASS: Record<string, string> = {
  speaking: 'bg-primary animate-pulse',
  listening: 'bg-emerald-500',
  thinking: 'bg-amber-500 animate-pulse',
  connecting: 'bg-amber-500 animate-pulse',
  initializing: 'bg-amber-500 animate-pulse',
  idle: 'bg-muted-foreground/60',
  disconnected: 'bg-destructive/70',
};

/**
 * Client-only VRM avatar viewer driven by LiveKit voice assistant state and audio.
 * Gracefully falls back to the provided AudioVisualizer when no model is present
 * or WebGL is unavailable.
 */
export function VrmAvatar({ modelUrl, isCompact = false, fallback, className }: VrmAvatarProps) {
  const { state, audioTrack } = useVoiceAssistant();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<VrmAvatarController | null>(null);

  const [status, setStatus] = useState<VrmLoadStatus>('idle');
  const [statusMessage, setStatusMessage] = useState<string | undefined>(undefined);

  const resolvedUrl = useMemo(() => resolveVrmModelUrl(modelUrl), [modelUrl]);
  const avatarState = useMemo(() => normalizeAvatarState(state), [state]);
  const stateLabel = useMemo(() => getAvatarStateLabel(avatarState), [avatarState]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const controller = new VrmAvatarController({
      container,
      modelUrl: resolvedUrl,
      onStatusChange: (update) => {
        setStatus(update.status);
        setStatusMessage(update.message);
      },
    });
    controllerRef.current = controller;

    void controller.initialize();

    return () => {
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [resolvedUrl]);

  useEffect(() => {
    controllerRef.current?.setAgentState(avatarState);
  }, [avatarState]);

  useEffect(() => {
    const mediaStreamTrack = audioTrack?.publication?.track?.mediaStreamTrack ?? null;
    controllerRef.current?.setAudioTrack(mediaStreamTrack);
  }, [audioTrack]);

  const showCanvas = status === 'ready';

  return (
    <div
      data-slot="vrm-avatar"
      data-vrm-status={status}
      data-avatar-state={avatarState}
      className={cn('relative flex items-center justify-center', className)}
    >
      {/* Keep mount node alive for WebGL initialization; crossfade smoothly when ready */}
      <div
        ref={containerRef}
        aria-hidden={!showCanvas}
        className={cn(
          'pointer-events-none absolute inset-0 transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none',
          showCanvas ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
        )}
      />

      {!showCanvas && fallback}

      {!isCompact && (
        <div
          aria-live="polite"
          className="pointer-events-none absolute -bottom-3 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5"
        >
          <span
            role="status"
            className="text-foreground bg-background/85 border-border inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-medium tracking-wider whitespace-nowrap uppercase backdrop-blur-sm"
          >
            <span
              aria-hidden="true"
              className={cn(
                'size-1.5 rounded-full',
                STATE_DOT_CLASS[avatarState] ?? 'bg-muted-foreground'
              )}
            />
            {stateLabel}
          </span>

          {status === 'loading' && (
            <span className="text-muted-foreground font-mono text-[10px] tracking-wide whitespace-nowrap uppercase">
              Checking avatar model…
            </span>
          )}

          {status === 'missing' && (
            <span
              title={statusMessage}
              className="text-muted-foreground bg-background/80 border-border/60 rounded-full border px-2.5 py-0.5 font-mono text-[10px] tracking-wide whitespace-nowrap uppercase backdrop-blur-sm"
            >
              VRM model missing &middot; Audio fallback
            </span>
          )}

          {status === 'error' && (
            <span
              title={statusMessage}
              className="text-muted-foreground bg-background/80 border-border/60 rounded-full border px-2.5 py-0.5 font-mono text-[10px] tracking-wide whitespace-nowrap uppercase backdrop-blur-sm"
            >
              VRM unavailable &middot; Audio fallback
            </span>
          )}
        </div>
      )}
    </div>
  );
}
