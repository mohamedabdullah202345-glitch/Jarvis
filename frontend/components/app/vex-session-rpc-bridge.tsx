'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { RpcInvocationData } from 'livekit-client';
import { toast } from 'sonner';
import { useRoomContext } from '@livekit/components-react';
import { DeviceConfirmationDialog } from '@/components/devices/device-confirmation-dialog';
import { MemoryConfirmationDialog } from '@/components/memory/memory-confirmation-dialog';
import {
  type ApprovedDeviceAuthorization,
  type DeviceConfirmationRequest,
  type DeviceConfirmationResponse,
  consumeAuthorizedDeviceCommand,
  getDeviceActionLabel,
  openExternalLinkSafely,
  parseDeviceConfirmationRequest,
} from '@/lib/devices/types';
import {
  type MemoryConfirmationRequest,
  type MemoryConfirmationResponse,
  getMemoryOperationLabel,
  parseMemoryConfirmationRequest,
} from '@/lib/memory/types';

/**
 * Persistent LiveKit RPC bridge mounted once inside AgentSessionProvider.
 * Switching between Vex views never unmounts this component, so active
 * device and memory confirmation handlers remain registered for the entire
 * session lifecycle.
 */
export function VexSessionRpcBridge() {
  const room = useRoomContext();

  const [pendingDeviceRequest, setPendingDeviceRequest] =
    useState<DeviceConfirmationRequest | null>(null);
  const pendingDeviceResolverRef = useRef<((response: DeviceConfirmationResponse) => void) | null>(
    null
  );
  const pendingDeviceRequestRef = useRef<DeviceConfirmationRequest | null>(null);
  const consumedDeviceRequestIdsRef = useRef<Set<string>>(new Set());
  const approvedDeviceAuthorizationsRef = useRef<Map<string, ApprovedDeviceAuthorization>>(
    new Map()
  );

  const [pendingMemoryRequest, setPendingMemoryRequest] =
    useState<MemoryConfirmationRequest | null>(null);
  const pendingMemoryResolverRef = useRef<((response: MemoryConfirmationResponse) => void) | null>(
    null
  );
  const pendingMemoryRequestRef = useRef<MemoryConfirmationRequest | null>(null);
  const consumedMemoryRequestIdsRef = useRef<Set<string>>(new Set());

  const resolvePendingDeviceRequest = useCallback(
    (status: 'approved' | 'rejected' | 'expired') => {
      const request = pendingDeviceRequest;
      const resolver = pendingDeviceResolverRef.current;
      pendingDeviceResolverRef.current = null;
      pendingDeviceRequestRef.current = null;
      setPendingDeviceRequest(null);

      if (!request || !resolver) return;

      if (status === 'rejected') {
        toast.info('Device action cancelled', {
          description: getDeviceActionLabel(request.action),
        });
      } else if (status === 'expired') {
        toast.warning('Device confirmation expired', {
          description: 'Nothing was executed.',
        });
      }

      resolver({
        request_id: request.request_id,
        challenge: request.challenge,
        fingerprint: request.fingerprint,
        room_name: request.room_name,
        participant_identity: request.participant_identity,
        device: request.device,
        action: request.action,
        status,
        approved: status === 'approved',
      });
    },
    [pendingDeviceRequest]
  );

  const resolvePendingMemoryRequest = useCallback(
    (status: 'approved' | 'rejected' | 'expired') => {
      const request = pendingMemoryRequest;
      const resolver = pendingMemoryResolverRef.current;
      pendingMemoryResolverRef.current = null;
      pendingMemoryRequestRef.current = null;
      setPendingMemoryRequest(null);

      if (!request || !resolver) return;

      const effectiveStatus =
        status === 'approved' && Date.now() / 1000 > request.expires_at ? 'expired' : status;

      if (effectiveStatus === 'rejected') {
        toast.info('Memory change cancelled', {
          description: getMemoryOperationLabel(request.operation),
        });
      } else if (effectiveStatus === 'expired') {
        toast.warning('Memory confirmation expired', {
          description: 'Nothing was saved.',
        });
      }

      resolver({
        request_id: request.request_id,
        challenge: request.challenge,
        fingerprint: request.fingerprint,
        operation: request.operation,
        status: effectiveStatus,
        approved: effectiveStatus === 'approved',
      });
    },
    [pendingMemoryRequest]
  );

  useEffect(() => {
    if (!room) return;

    const approvedDeviceAuthorizations = approvedDeviceAuthorizationsRef.current;
    const consumedDeviceRequestIds = consumedDeviceRequestIdsRef.current;
    const consumedMemoryRequestIds = consumedMemoryRequestIdsRef.current;

    const handleDeviceCommand = async (data: RpcInvocationData) => {
      try {
        const parsed = consumeAuthorizedDeviceCommand(data.payload, approvedDeviceAuthorizations, {
          room_name: room.name,
          participant_identity: room.localParticipant.identity,
          caller_identity: data.callerIdentity,
        });
        if (!parsed.ok) {
          toast.error('Device action rejected', { description: parsed.message });
          return JSON.stringify({ status: 'rejected', message: parsed.message });
        }

        const { action, device, target } = parsed.command;

        if (action === 'open_link' || action === 'send_link') {
          const outcome = openExternalLinkSafely(target, device);
          if (outcome.status === 'ok') {
            toast.success('Opened link', { description: target });
          } else {
            toast.error('Could not open link', { description: outcome.message });
          }
          return JSON.stringify(outcome);
        }

        if (action === 'copy_text') {
          if (!navigator.clipboard?.writeText) {
            toast.warning('Clipboard unavailable', {
              description: 'Your browser does not allow clipboard writes here.',
            });
            return JSON.stringify({
              status: 'unsupported',
              message: 'Clipboard API is unavailable in this browser context.',
            });
          }
          await navigator.clipboard.writeText(target);
          toast.success('Copied text to clipboard', {
            description: target.length > 60 ? `${target.slice(0, 57)}…` : target,
          });
          return JSON.stringify({
            status: 'ok',
            message: `Copied text to clipboard on ${device}.`,
          });
        }

        return JSON.stringify({
          status: 'unsupported',
          message: `The web client cannot perform "${action}" on ${device}.`,
        });
      } catch (err) {
        console.error('deviceCommand failed:', err);
        toast.error('Device action failed', {
          description: err instanceof Error ? err.message : 'Unexpected client error.',
        });
        return JSON.stringify({ status: 'error', message: 'Device action failed.' });
      }
    };

    const handleDeviceConfirmation = async (data: RpcInvocationData) => {
      const request = parseDeviceConfirmationRequest(data.payload);
      if (!request) {
        return JSON.stringify({ status: 'error', message: 'Invalid confirmation request.' });
      }

      if (
        consumedDeviceRequestIds.has(request.request_id) ||
        pendingDeviceResolverRef.current !== null
      ) {
        return JSON.stringify({
          request_id: request.request_id,
          challenge: request.challenge,
          fingerprint: request.fingerprint,
          room_name: request.room_name,
          participant_identity: request.participant_identity,
          device: request.device,
          action: request.action,
          status: 'rejected',
          approved: false,
        });
      }

      consumedDeviceRequestIds.add(request.request_id);

      if (
        request.participant_identity !== room.localParticipant.identity ||
        request.room_name !== room.name ||
        typeof data.callerIdentity !== 'string' ||
        !data.callerIdentity
      ) {
        return JSON.stringify({
          request_id: request.request_id,
          challenge: request.challenge,
          fingerprint: request.fingerprint,
          room_name: request.room_name,
          participant_identity: request.participant_identity,
          device: request.device,
          action: request.action,
          status: 'rejected',
          approved: false,
        });
      }

      if (Date.now() / 1000 > request.expires_at) {
        toast.warning('Device confirmation expired', { description: 'Nothing was executed.' });
        return JSON.stringify({
          request_id: request.request_id,
          challenge: request.challenge,
          fingerprint: request.fingerprint,
          room_name: request.room_name,
          participant_identity: request.participant_identity,
          device: request.device,
          action: request.action,
          status: 'expired',
          approved: false,
        });
      }

      const response = await new Promise<DeviceConfirmationResponse>((resolve) => {
        pendingDeviceRequestRef.current = request;
        pendingDeviceResolverRef.current = resolve;
        setPendingDeviceRequest(request);
      });

      if (response.status === 'approved') {
        if (Date.now() / 1000 >= request.expires_at) {
          toast.warning('Device confirmation expired', { description: 'Nothing was executed.' });
          return JSON.stringify({ ...response, status: 'expired', approved: false });
        }
        approvedDeviceAuthorizations.set(request.request_id, {
          ...request,
          caller_identity: data.callerIdentity,
        });
      }

      return JSON.stringify(response);
    };

    const handleMemoryConfirmation = async (data: RpcInvocationData) => {
      const request = parseMemoryConfirmationRequest(data.payload);
      if (!request) {
        return JSON.stringify({ status: 'error', message: 'Invalid confirmation request.' });
      }

      if (
        consumedMemoryRequestIds.has(request.request_id) ||
        pendingMemoryResolverRef.current !== null
      ) {
        return JSON.stringify({
          request_id: request.request_id,
          challenge: request.challenge,
          fingerprint: request.fingerprint,
          operation: request.operation,
          status: 'rejected',
          approved: false,
        });
      }

      consumedMemoryRequestIds.add(request.request_id);

      if (Date.now() / 1000 > request.expires_at) {
        toast.warning('Memory confirmation expired', { description: 'Nothing was saved.' });
        return JSON.stringify({
          request_id: request.request_id,
          challenge: request.challenge,
          fingerprint: request.fingerprint,
          operation: request.operation,
          status: 'expired',
          approved: false,
        });
      }

      const response = await new Promise<MemoryConfirmationResponse>((resolve) => {
        pendingMemoryRequestRef.current = request;
        pendingMemoryResolverRef.current = resolve;
        setPendingMemoryRequest(request);
      });

      return JSON.stringify(response);
    };

    room.localParticipant.registerRpcMethod('deviceCommand', handleDeviceCommand);
    room.localParticipant.registerRpcMethod('confirmDeviceAction', handleDeviceConfirmation);
    room.localParticipant.registerRpcMethod('confirmMemoryMutation', handleMemoryConfirmation);

    return () => {
      // Never abandon an in-flight RPC when the room changes or the bridge unmounts.
      const pendingDevice = pendingDeviceRequestRef.current;
      const resolveDevice = pendingDeviceResolverRef.current;
      pendingDeviceRequestRef.current = null;
      pendingDeviceResolverRef.current = null;
      if (pendingDevice && resolveDevice) {
        resolveDevice({
          request_id: pendingDevice.request_id,
          challenge: pendingDevice.challenge,
          fingerprint: pendingDevice.fingerprint,
          room_name: pendingDevice.room_name,
          participant_identity: pendingDevice.participant_identity,
          device: pendingDevice.device,
          action: pendingDevice.action,
          status: 'rejected',
          approved: false,
        });
      }

      const pendingMemory = pendingMemoryRequestRef.current;
      const resolveMemory = pendingMemoryResolverRef.current;
      pendingMemoryRequestRef.current = null;
      pendingMemoryResolverRef.current = null;
      if (pendingMemory && resolveMemory) {
        resolveMemory({
          request_id: pendingMemory.request_id,
          challenge: pendingMemory.challenge,
          fingerprint: pendingMemory.fingerprint,
          operation: pendingMemory.operation,
          status: 'rejected',
          approved: false,
        });
      }

      approvedDeviceAuthorizations.clear();
      consumedDeviceRequestIds.clear();
      consumedMemoryRequestIds.clear();
      setPendingDeviceRequest(null);
      setPendingMemoryRequest(null);
      room.localParticipant.unregisterRpcMethod?.('deviceCommand');
      room.localParticipant.unregisterRpcMethod?.('confirmDeviceAction');
      room.localParticipant.unregisterRpcMethod?.('confirmMemoryMutation');
    };
  }, [room]);

  return (
    <>
      <DeviceConfirmationDialog
        request={pendingDeviceRequest}
        onApprove={() => resolvePendingDeviceRequest('approved')}
        onCancel={() => resolvePendingDeviceRequest('rejected')}
        onExpire={() => resolvePendingDeviceRequest('expired')}
      />
      <MemoryConfirmationDialog
        request={pendingMemoryRequest}
        onApprove={() => resolvePendingMemoryRequest('approved')}
        onCancel={() => resolvePendingMemoryRequest('rejected')}
        onExpire={() => resolvePendingMemoryRequest('expired')}
      />
    </>
  );
}
