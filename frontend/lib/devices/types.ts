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
  device: 'phone' | 'laptop';
  action: AllowedDeviceAction;
  target: string;
}

export interface ApprovedDeviceAuthorization extends DeviceConfirmationRequest {
  caller_identity: string;
}

export interface DeviceCommandContext {
  room_name: string;
  participant_identity: string;
  caller_identity: string;
}

/**
 * Open a validated http/https URL in a new tab and report failure honestly if
 * the browser blocks the popup (window.open returns null).
 */
export function openExternalLinkSafely(
  url: string,
  device: string,
  openFn: (target: string, windowTarget?: string, features?: string) => unknown = (t, w, f) =>
    window.open(t, w, f)
): { status: 'ok' | 'error'; message: string } {
  const opened = openFn(url, '_blank', 'noopener,noreferrer');
  if (!opened) {
    return {
      status: 'error',
      message: `Browser blocked opening the link on ${device}. Allow popups and try again.`,
    };
  }
  return {
    status: 'ok',
    message: `Opened link on ${device}.`,
  };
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
    !['phone', 'laptop'].includes(req.device.trim().toLowerCase()) ||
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
  if (device !== 'phone' && device !== 'laptop') {
    return { ok: false, message: 'Only one explicitly selected device is supported.' };
  }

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

/**
 * Validate and consume the one-shot approval on the web client before any side effect.
 * A command RPC without a matching approval created by the confirmation dialog is rejected.
 */
export function consumeAuthorizedDeviceCommand(
  rawPayload: string,
  approvals: Map<string, ApprovedDeviceAuthorization>,
  context: DeviceCommandContext,
  nowSeconds = Date.now() / 1000
): { ok: true; command: ValidatedDeviceCommand } | { ok: false; message: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(rawPayload);
  } catch {
    return { ok: false, message: 'Invalid authorized device command.' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, message: 'Invalid authorized device command.' };
  }

  const payload = raw as Record<string, unknown>;
  const expectedKeys = [
    'action',
    'authorization_id',
    'challenge',
    'device',
    'expires_at',
    'fingerprint',
    'participant_identity',
    'room_name',
    'target',
  ].sort();
  if (Object.keys(payload).sort().join('|') !== expectedKeys.join('|')) {
    return { ok: false, message: 'Unexpected or missing authorization fields.' };
  }

  if (
    typeof payload.authorization_id !== 'string' ||
    !payload.authorization_id ||
    typeof payload.challenge !== 'string' ||
    !payload.challenge ||
    typeof payload.fingerprint !== 'string' ||
    !payload.fingerprint ||
    typeof payload.room_name !== 'string' ||
    typeof payload.participant_identity !== 'string' ||
    typeof payload.expires_at !== 'number' ||
    !Number.isFinite(payload.expires_at)
  ) {
    return { ok: false, message: 'Invalid authorization token.' };
  }

  const approval = approvals.get(payload.authorization_id);
  if (!approval) {
    return { ok: false, message: 'No matching user approval exists. Nothing was executed.' };
  }

  // Consume before validating the remainder or invoking any browser API: failed attempts
  // cannot be retried with a modified payload.
  approvals.delete(payload.authorization_id);

  if (nowSeconds >= approval.expires_at || nowSeconds >= payload.expires_at) {
    return { ok: false, message: 'Device approval expired. Nothing was executed.' };
  }

  const parsed = parseDeviceCommandPayload(rawPayload);
  if (!parsed.ok) return parsed;

  const canonicalTarget = (action: AllowedDeviceAction, target: string): string => {
    if (action === 'open_link' || action === 'send_link') {
      return isValidHttpUrl(target)?.toString() ?? '';
    }
    return target.trim();
  };

  if (
    payload.authorization_id !== approval.request_id ||
    payload.challenge !== approval.challenge ||
    payload.fingerprint !== approval.fingerprint ||
    payload.room_name !== approval.room_name ||
    payload.participant_identity !== approval.participant_identity ||
    payload.device !== approval.device ||
    payload.action !== approval.action ||
    canonicalTarget(parsed.command.action, parsed.command.target) !==
      canonicalTarget(approval.action, approval.target) ||
    payload.expires_at !== approval.expires_at ||
    context.room_name !== approval.room_name ||
    context.participant_identity !== approval.participant_identity ||
    context.caller_identity !== approval.caller_identity
  ) {
    return { ok: false, message: 'Device command does not match the approved request.' };
  }

  return parsed;
}
