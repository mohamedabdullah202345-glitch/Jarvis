'use client';

import React, { useEffect, useState } from 'react';
import { DatabaseIcon } from '@phosphor-icons/react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button } from '@/components/ui/button';
import { type MemoryConfirmationRequest, getMemoryOperationLabel } from '@/lib/memory/types';

export interface MemoryConfirmationDialogProps {
  request: MemoryConfirmationRequest | null;
  onApprove: () => void;
  onCancel: () => void;
  onExpire: () => void;
}

/**
 * Accessible Radix confirmation modal for persistent SQLite memory mutations.
 * Replaces native window.confirm while preserving one-shot challenge/fingerprint
 * semantics and expiry enforcement.
 */
export function MemoryConfirmationDialog({
  request,
  onApprove,
  onCancel,
  onExpire,
}: MemoryConfirmationDialogProps) {
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (!request) return;

    const updateRemaining = () => {
      const remaining = Math.max(0, Math.ceil(request.expires_at - Date.now() / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) {
        onExpire();
      }
    };

    updateRemaining();
    const timer = window.setInterval(updateRemaining, 500);
    return () => window.clearInterval(timer);
  }, [request, onExpire]);

  return (
    <Dialog.Root
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs" />
        <Dialog.Content className="vex-glass text-foreground fixed top-1/2 left-1/2 z-[75] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl p-5 focus:outline-none">
          {request && (
            <>
              <div className="flex items-start gap-3">
                <div className="bg-vex-cyan/15 text-vex-cyan flex size-9 shrink-0 items-center justify-center rounded-full">
                  <DatabaseIcon size={20} weight="bold" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <Dialog.Title className="text-base font-semibold tracking-tight">
                    Confirm memory change
                  </Dialog.Title>
                  <Dialog.Description className="text-muted-foreground mt-1 text-xs leading-5">
                    {getMemoryOperationLabel(request.operation)}. Nothing is saved until you
                    approve.
                  </Dialog.Description>
                </div>
              </div>

              <pre className="bg-background/80 border-border mt-4 max-h-48 overflow-auto rounded-lg border p-3 font-mono text-[11px] leading-5 break-words whitespace-pre-wrap">
                {JSON.stringify(request.details, null, 2)}
              </pre>

              <p
                role="status"
                aria-live="polite"
                className="text-muted-foreground mt-3 font-mono text-[11px]"
              >
                Expires in {secondsLeft}s &middot; Single-use approval
              </p>

              <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={onCancel}>
                  Cancel
                </Button>
                <Button type="button" variant="default" onClick={onApprove}>
                  Approve change
                </Button>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
