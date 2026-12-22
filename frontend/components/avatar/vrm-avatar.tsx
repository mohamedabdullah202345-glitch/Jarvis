'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVoiceAssistant } from '@livekit/components-react';
import { cn } from '@/lib/shadcn/utils';
import { type VrmLoadStatus, normalizeAvatarState, resolveVrmModelUrl } from '@/lib/vrm/types';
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

/**
 * Client-only VRM avatar viewer driven by LiveKit voice assistant state and audio.
 * Gracefully falls back to the provided AudioVisualizer when no model is present.
 */
export function VrmAvatar({ modelUrl, isCompact = false, fallback, className }: VrmAvatarProps) {
  const { state, audioTrack } = useVoiceAssistant();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<VrmAvatarController | null>(null);

  const [status, setStatus] = useState<VrmLoadStatus>('idle');
  const [statusMessage, setStatusMessage] = useState<string | undefined>(undefined);

  const resolvedUrl = useMemo(() => resolveVrmModelUrl(modelUrl), [modelUrl]);
  const avatarState = useMemo(() => normalizeAvatarState(state), [state]);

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
      {/* Keep mount node alive for WebGL initialization; hide until ready */}
      <div
        ref={containerRef}
        aria-hidden={!showCanvas}
        className={cn(
          'pointer-events-none absolute inset-0 transition-opacity duration-300',
          showCanvas ? 'opacity-100' : 'opacity-0'
        )}
      />

      {!showCanvas && fallback}

      {!isCompact && status === 'missing' && (
        <span
          role="status"
          title={statusMessage}
          className="text-muted-foreground bg-background/80 border-border/60 pointer-events-none absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full border px-2.5 py-0.5 font-mono text-[10px] tracking-wide whitespace-nowrap uppercase backdrop-blur-sm"
        >
          VRM model missing · Audio fallback
        </span>
      )}

      {!isCompact && status === 'error' && (
        <span
          role="status"
          title={statusMessage}
          className="text-muted-foreground bg-background/80 border-border/60 pointer-events-none absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full border px-2.5 py-0.5 font-mono text-[10px] tracking-wide whitespace-nowrap uppercase backdrop-blur-sm"
        >
          VRM unavailable · Audio fallback
        </span>
      )}
    </div>
  );
}
