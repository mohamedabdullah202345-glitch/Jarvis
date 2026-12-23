'use client';

import React from 'react';
import { ShieldAlert, User } from 'lucide-react';
import { useConnectionState, useRoomContext, useSessionContext } from '@livekit/components-react';

export function AccountView() {
  const { isConnected } = useSessionContext();
  const connectionState = useConnectionState();
  const room = useRoomContext();

  const participantIdentity =
    isConnected && room?.localParticipant?.identity ? room.localParticipant.identity : null;
  const roomName = isConnected && room?.name ? room.name : null;

  return (
    <div className="min-h-svh px-4 pt-16 pb-24 md:pr-8 md:pb-10 md:pl-[104px]">
      <header className="mb-6 max-w-2xl">
        <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
          Account
        </h1>
        <p className="text-muted-foreground mt-1 text-sm leading-6">
          Current local session identity and authentication status.
        </p>
      </header>

      <div className="max-w-2xl space-y-5">
        <section className="vex-glass flex items-start gap-4 rounded-2xl p-5">
          <div className="bg-vex-cyan/15 text-vex-cyan flex size-11 shrink-0 items-center justify-center rounded-full">
            <User className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground font-mono uppercase">Session status</span>
              <span className="text-foreground font-mono uppercase">{connectionState}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground font-mono uppercase">Participant ID</span>
              <span className="text-foreground truncate font-mono">
                {participantIdentity ?? 'Not connected'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground font-mono uppercase">Room name</span>
              <span className="text-foreground truncate font-mono">
                {roomName ?? 'No active room'}
              </span>
            </div>
          </div>
        </section>

        <section className="vex-glass flex items-start gap-3 rounded-2xl p-5">
          <ShieldAlert
            className="mt-0.5 size-5 shrink-0 text-amber-400"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <div className="space-y-1">
            <h2 className="text-foreground text-sm font-semibold">Authentication not configured</h2>
            <p className="text-muted-foreground text-xs leading-5">
              This build uses the local development token endpoint (
              <code className="bg-muted rounded px-1 font-mono text-[11px]">/api/token</code>) and
              generates ephemeral session identities. User accounts, subscriptions, and linked
              multi-device sync are not implemented yet.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
