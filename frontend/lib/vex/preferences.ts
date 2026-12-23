'use client';

import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_VRM_MODEL_URL } from '../vrm/types';

export type PresenceMode = 'character' | 'orb';
export type VisualizerStyle = 'grid' | 'aura' | 'wave' | 'radial' | 'bar';

export interface VexPreferences {
  presenceMode: PresenceMode;
  vrmModelUrl: string;
  visualizerStyle: VisualizerStyle;
  visualizerColor: `#${string}`;
}

export const DEFAULT_VEX_PREFERENCES: VexPreferences = {
  presenceMode: 'character',
  vrmModelUrl: DEFAULT_VRM_MODEL_URL,
  visualizerStyle: 'grid',
  visualizerColor: '#06B6D4',
};

const STORAGE_KEY = 'vex.preferences.v1';

const VALID_PRESENCE_MODES = new Set<PresenceMode>(['character', 'orb']);
const VALID_VISUALIZER_STYLES = new Set<VisualizerStyle>(['grid', 'aura', 'wave', 'radial', 'bar']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizePreferences(raw: unknown): VexPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_VEX_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  const presenceMode =
    typeof obj.presenceMode === 'string' &&
    VALID_PRESENCE_MODES.has(obj.presenceMode as PresenceMode)
      ? (obj.presenceMode as PresenceMode)
      : DEFAULT_VEX_PREFERENCES.presenceMode;
  const vrmModelUrl =
    typeof obj.vrmModelUrl === 'string' && obj.vrmModelUrl.trim()
      ? obj.vrmModelUrl.trim()
      : DEFAULT_VEX_PREFERENCES.vrmModelUrl;
  const visualizerStyle =
    typeof obj.visualizerStyle === 'string' &&
    VALID_VISUALIZER_STYLES.has(obj.visualizerStyle as VisualizerStyle)
      ? (obj.visualizerStyle as VisualizerStyle)
      : DEFAULT_VEX_PREFERENCES.visualizerStyle;
  const visualizerColor =
    typeof obj.visualizerColor === 'string' && HEX_COLOR_RE.test(obj.visualizerColor)
      ? (obj.visualizerColor as `#${string}`)
      : DEFAULT_VEX_PREFERENCES.visualizerColor;

  return { presenceMode, vrmModelUrl, visualizerStyle, visualizerColor };
}

export function loadVexPreferences(): VexPreferences {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_VEX_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VEX_PREFERENCES };
    return sanitizePreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_VEX_PREFERENCES };
  }
}

export function saveVexPreferences(prefs: VexPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

export function useVexPreferences() {
  const [preferences, setPreferences] = useState<VexPreferences>(DEFAULT_VEX_PREFERENCES);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setPreferences(loadVexPreferences());
    setHydrated(true);
  }, []);

  const updatePreferences = useCallback((patch: Partial<VexPreferences>) => {
    setPreferences((prev) => {
      const next = sanitizePreferences({ ...prev, ...patch });
      saveVexPreferences(next);
      return next;
    });
  }, []);

  const resetPreferences = useCallback(() => {
    const next = { ...DEFAULT_VEX_PREFERENCES };
    saveVexPreferences(next);
    setPreferences(next);
  }, []);

  return { preferences, hydrated, updatePreferences, resetPreferences };
}
