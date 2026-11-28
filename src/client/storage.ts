import { parseUserContext } from '../shared/validation.ts';
import type { UserContext } from '../shared/types.ts';

export const STORAGE_KEY = 'breathewise.context.v1';

export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** localStorage can throw (privacy modes, disabled storage); callers then simply don't persist. */
export function browserStorage(): KeyValueStore | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadContext(store: KeyValueStore | null): UserContext | null {
  if (!store) return null;
  try {
    const raw = store.getItem(STORAGE_KEY);
    return raw ? parseUserContext(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveContext(store: KeyValueStore | null, context: UserContext): boolean {
  if (!store) return false;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(context));
    return true;
  } catch {
    return false;
  }
}

export function clearContext(store: KeyValueStore | null): void {
  try {
    store?.removeItem(STORAGE_KEY);
  } catch {
    // Nothing else to clear if storage is unavailable.
  }
}
