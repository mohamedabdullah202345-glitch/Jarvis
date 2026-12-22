'use client';

import React, { useEffect, useState } from 'react';
import { ShieldCheckIcon } from '@phosphor-icons/react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button } from '@/components/ui/button';
import { type DeviceConfirmationRequest, getDeviceActionLabel } from '@/lib/devices/types';

export interface DeviceConfirmationDialogProps {
  request: DeviceConfirmationRequest | null;
  onApprove: () => void;
  onCancel: () => void;
  onExpire: () => void;
}

/**
 * Accessible confirmation modal for allowlisted Jarvis device actions (M7).
 * Shows the exact action, target device, validated target value, and expiry
 * countdown. Distinct Cancel and Approve buttons prevent accidental approval.
 */
export function DeviceConfirmationDialog({
  request,
  onApprove,
  onCancel,
  onExpire,
}: DeviceConfirmationDialogProps) {
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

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
        if (!open) {
          onCancel();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-xs" />
        <Dialog.Content className="bg-background border-border text-foreground fixed top-1/2 left-1/2 z-[75] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border p-5 shadow-2xl focus:outline-none">
          {request && (
            <>
              <div className="flex items-start gap-3">
                <div className="bg-accent text-foreground flex size-9 shrink-0 items-center justify-center rounded-full">
                  <ShieldCheckIcon size={20} weight="bold" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <Dialog.Title className="text-base font-semibold tracking-tight">
                    Confirm device action
                  </Dialog.Title>
                  <Dialog.Description className="text-muted-foreground mt-1 text-xs leading-5">
                    Review the exact action below. Nothing runs unless you approve it.
                  </Dialog.Description>
                </div>
              </div>

              <dl className="bg-muted/60 border-border/70 mt-4 space-y-2.5 rounded-lg border p-3 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground font-mono tracking-wide uppercase">
                    Action
                  </dt>
                  <dd className="font-medium">{getDeviceActionLabel(request.action)}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground font-mono tracking-wide uppercase">
                    Device
                  </dt>
                  <dd className="font-mono uppercase">{request.device}</dd>
                </div>
                <div className="space-y-1">
                  <dt className="text-muted-foreground font-mono tracking-wide uppercase">
                    Target
                  </dt>
                  <dd className="bg-background border-border max-h-32 overflow-auto rounded-md border p-2 font-mono text-[11px] break-all whitespace-pre-wrap">
                    {request.target}
                  </dd>
                </div>
              </dl>

              <p
                role="status"
                aria-live="polite"
                className="text-muted-foreground mt-3 font-mono text-[11px]"
              >
                Expires in {secondsLeft}s &middot; Single-use authorization
              </p>

              <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={onCancel}>
                  Cancel
                </Button>
                <Button type="button" variant="default" onClick={onApprove}>
                  Approve action
                </Button>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
