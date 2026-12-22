export type AvatarAgentState =
  | 'disconnected'
  | 'connecting'
  | 'initializing'
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking';

export type VrmLoadStatus = 'idle' | 'loading' | 'ready' | 'missing' | 'error';

export interface VrmStatusUpdate {
  status: VrmLoadStatus;
  message?: string;
}

export interface LipSyncSample {
  /** Normalized mouth openness in range [0, 1]. */
  openness: number;
  /** Subtle rounded vowel bias in range [0, 1]. */
  roundness: number;
}

export const DEFAULT_VRM_MODEL_URL = '/models/avatar.vrm';

/**
 * Resolve the configured VRM model URL from environment or fallback default.
 */
export function resolveVrmModelUrl(explicitUrl?: string): string {
  const candidate = explicitUrl?.trim() || process.env.NEXT_PUBLIC_VRM_MODEL_URL?.trim();
  return candidate || DEFAULT_VRM_MODEL_URL;
}

/**
 * Map LiveKit voice assistant state strings to a normalized avatar state.
 */
export function normalizeAvatarState(state?: string): AvatarAgentState {
  switch (state) {
    case 'speaking':
      return 'speaking';
    case 'listening':
      return 'listening';
    case 'thinking':
      return 'thinking';
    case 'connecting':
      return 'connecting';
    case 'initializing':
    case 'pre-connect-buffering':
      return 'initializing';
    case 'idle':
      return 'idle';
    default:
      return 'disconnected';
  }
}

/**
 * Safe check for whether the browser environment appears to support WebGL.
 */
export function isWebGLAvailable(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }

  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    );
  } catch {
    return false;
  }
}
