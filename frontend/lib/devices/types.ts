export const ALLOWED_DEVICE_ACTIONS = ['open_link', 'send_link', 'copy_text'] as const;
export type AllowedDeviceAction = (typeof ALLOWED_DEVICE_ACTIONS)[number];

export interface DeviceConfirmationRequest {
  request_id: string;
  challenge: string;
  fingerprint: string;
  room_name: string;
  participant_identity: string;
  device: string;
  action: AllowedDeviceAction;
  target: string;
  summary: string;
  expires_at: number;
}

export interface DeviceConfirmationResponse {
  request_id: string;
  challenge: string;
  fingerprint: string;
  room_name: string;
  participant_identity: string;
  device: string;
  action: AllowedDeviceAction;
  status: 'approved' | 'rejected' | 'expired';
  approved: boolean;
}

export interface ValidatedDeviceCommand {
  device: string;
  action: AllowedDeviceAction;
  target: string;
}

export function isAllowedDeviceAction(value: unknown): value is AllowedDeviceAction {
  return (
    typeof value === 'string' &&
    (ALLOWED_DEVICE_ACTIONS as readonly string[]).includes(value.trim().toLowerCase())
  );
}

export function getDeviceActionLabel(action: AllowedDeviceAction): string {
  switch (action) {
    case 'open_link':
      return 'Open link in browser';
    case 'send_link':
      return 'Send and open link in browser';
    case 'copy_text':
      return 'Copy text to clipboard';
  }
}

export function isValidHttpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    if (url.username || url.password) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

export function parseDeviceConfirmationRequest(
  rawPayload: string
): DeviceConfirmationRequest | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawPayload);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') {
    return null;
  }

  const req = parsed as Record<string, unknown>;
  if (
    typeof req.request_id !== 'string' ||
    !req.request_id ||
    typeof req.challenge !== 'string' ||
    !req.challenge ||
    typeof req.fingerprint !== 'string' ||
    !req.fingerprint ||
    typeof req.room_name !== 'string' ||
    !req.room_name ||
    typeof req.participant_identity !== 'string' ||
    !req.participant_identity ||
    typeof req.device !== 'string' ||
    !req.device ||
    !isAllowedDeviceAction(req.action) ||
    typeof req.target !== 'string' ||
    !req.target.trim() ||
    typeof req.summary !== 'string' ||
    typeof req.expires_at !== 'number' ||
    !Number.isFinite(req.expires_at)
  ) {
    return null;
  }

  const action = req.action.trim().toLowerCase() as AllowedDeviceAction;
  const target = req.target.trim();
  if ((action === 'open_link' || action === 'send_link') && !isValidHttpUrl(target)) {
    return null;
  }
  if (action === 'copy_text' && target.length > 500) {
    return null;
  }

  return {
    request_id: req.request_id,
    challenge: req.challenge,
    fingerprint: req.fingerprint,
    room_name: req.room_name,
    participant_identity: req.participant_identity,
    device: req.device.trim().toLowerCase(),
    action,
    target,
    summary: req.summary,
    expires_at: req.expires_at,
  };
}

export function parseDeviceCommandPayload(
  rawPayload: string
): { ok: true; command: ValidatedDeviceCommand } | { ok: false; message: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawPayload);
  } catch {
    return { ok: false, message: 'Invalid command payload.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, message: 'Invalid command payload.' };
  }

  const cmd = parsed as Record<string, unknown>;
  const action = typeof cmd.action === 'string' ? cmd.action.trim().toLowerCase() : '';
  const device = typeof cmd.device === 'string' ? cmd.device.trim().toLowerCase() : 'unknown';

  if (!action) {
    return { ok: false, message: 'Missing command action.' };
  }

  if (!isAllowedDeviceAction(action)) {
    return {
      ok: false,
      message: `The web client cannot perform "${action}" on ${device}.`,
    };
  }

  if (typeof cmd.target !== 'string' || !cmd.target.trim()) {
    return { ok: false, message: 'Missing target value.' };
  }

  const target = cmd.target.trim();
  if (action === 'open_link' || action === 'send_link') {
    const url = isValidHttpUrl(target);
    if (!url) {
      return { ok: false, message: 'Only valid http and https URLs are allowed.' };
    }
    return { ok: true, command: { device, action, target: url.toString() } };
  }

  if (target.length > 500) {
    return { ok: false, message: 'Text to copy exceeds the 500 character limit.' };
  }

  return { ok: true, command: { device, action, target } };
}
