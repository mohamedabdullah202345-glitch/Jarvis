import { isValidHttpUrl } from '../devices/types';

export interface UserResource {
  id: string;
  title: string;
  url: string;
  category: string;
  createdAt: string;
}

const RESOURCES_STORAGE_KEY = 'vex.resources.v1';

export function loadUserResources(): UserResource[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RESOURCES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is UserResource =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as UserResource).id === 'string' &&
        typeof (item as UserResource).title === 'string' &&
        typeof (item as UserResource).url === 'string' &&
        isValidHttpUrl((item as UserResource).url) !== null
    );
  } catch {
    return [];
  }
}

export function saveUserResources(resources: UserResource[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RESOURCES_STORAGE_KEY, JSON.stringify(resources));
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

export function createResource(
  title: string,
  rawUrl: string,
  category = 'General'
): { ok: true; resource: UserResource } | { ok: false; error: string } {
  const cleanTitle = title.trim();
  if (!cleanTitle) {
    return { ok: false, error: 'Title is required.' };
  }
  const url = isValidHttpUrl(rawUrl.trim());
  if (!url) {
    return { ok: false, error: 'Enter a valid http:// or https:// URL without credentials.' };
  }
  return {
    ok: true,
    resource: {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title: cleanTitle.slice(0, 120),
      url: url.toString(),
      category: category.trim().slice(0, 40) || 'General',
      createdAt: new Date().toISOString(),
    },
  };
}
