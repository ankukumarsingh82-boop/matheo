/**
 * unread-store.ts
 * Lightweight localStorage-backed store for tracking which announcement/
 * assignment IDs a student has already seen. No backend required.
 */

const PREFIX = 'vedora.unread.';

function seenKey(classId: string): string {
  return `${PREFIX}${classId}.seen`;
}

function loadSeen(classId: string): Set<string> {
  try {
    const raw = localStorage.getItem(seenKey(classId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveSeen(classId: string, seen: Set<string>): void {
  try {
    localStorage.setItem(seenKey(classId), JSON.stringify([...seen]));
    window.dispatchEvent(new CustomEvent('vedora:unread-change', { detail: { classId } }));
  } catch {
    // localStorage unavailable — silently ignore
  }
}

/** Mark a single item (announcement or assignment id) as seen */
export function markSeen(classId: string, itemId: string): void {
  const seen = loadSeen(classId);
  seen.add(itemId);
  saveSeen(classId, seen);
}

/** Mark all items for a class as seen (pass the full list of current IDs) */
export function markAllSeen(classId: string, itemIds: string[]): void {
  const seen = loadSeen(classId);
  for (const id of itemIds) seen.add(id);
  saveSeen(classId, seen);
}

/** How many items from `itemIds` are NOT yet seen */
export function getUnreadCount(classId: string, itemIds: string[]): number {
  const seen = loadSeen(classId);
  return itemIds.filter((id) => !seen.has(id)).length;
}

/** True if a specific item has not been seen */
export function isUnread(classId: string, itemId: string): boolean {
  return !loadSeen(classId).has(itemId);
}

/**
 * Subscribe to unread changes for any class.
 * Returns an unsubscribe function.
 */
export function subscribeToUnread(callback: (classId: string) => void): () => void {
  const handler = (e: Event) => {
    const classId = (e as CustomEvent<{ classId: string }>).detail?.classId;
    if (classId) callback(classId);
  };
  window.addEventListener('vedora:unread-change', handler);
  return () => window.removeEventListener('vedora:unread-change', handler);
}
