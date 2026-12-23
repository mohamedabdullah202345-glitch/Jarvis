export const ALLOWED_MEMORY_OPERATIONS = [
  'remember_fact',
  'update_memory',
  'forget_memory',
] as const;
export type AllowedMemoryOperation = (typeof ALLOWED_MEMORY_OPERATIONS)[number];

export interface MemoryConfirmationRequest {
  request_id: string;
  challenge: string;
  fingerprint: string;
  operation: AllowedMemoryOperation;
  details: Record<string, unknown>;
  expires_at: number;
}

export interface MemoryConfirmationResponse {
  request_id: string;
  challenge: string;
  fingerprint: string;
  operation: AllowedMemoryOperation;
  status: 'approved' | 'rejected' | 'expired';
  approved: boolean;
}

export function isAllowedMemoryOperation(value: unknown): value is AllowedMemoryOperation {
  return (
    typeof value === 'string' && (ALLOWED_MEMORY_OPERATIONS as readonly string[]).includes(value)
  );
}

export function getMemoryOperationLabel(operation: AllowedMemoryOperation): string {
  switch (operation) {
    case 'remember_fact':
      return 'Save new fact to persistent memory';
    case 'update_memory':
      return 'Update existing saved memory';
    case 'forget_memory':
      return 'Delete saved memory';
  }
}

export function parseMemoryConfirmationRequest(
  rawPayload: string
): MemoryConfirmationRequest | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawPayload);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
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
    !isAllowedMemoryOperation(req.operation) ||
    !req.details ||
    typeof req.details !== 'object' ||
    Array.isArray(req.details) ||
    typeof req.expires_at !== 'number' ||
    !Number.isFinite(req.expires_at)
  ) {
    return null;
  }

  return {
    request_id: req.request_id,
    challenge: req.challenge,
    fingerprint: req.fingerprint,
    operation: req.operation,
    details: req.details as Record<string, unknown>,
    expires_at: req.expires_at,
  };
}
