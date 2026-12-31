// Chat-list ordering shared by the web Chats list and Home personal chats.
// A chat with a newer message must rise to the top; chats the user pinned
// stay above unpinned chats (existing option), newest first inside each
// group. Archived chats stay hidden only until a message newer than the
// last one the user had seen when archiving arrives.

export type ChatOrderPref = { pinned?: boolean; archived?: boolean };

export function sortChatsByActivity<T extends { id: string }>(
  rooms: readonly T[],
  prefs: Record<string, ChatOrderPref | undefined>,
  lastAtMs: (room: T) => number,
): T[] {
  return [...rooms].sort((a, b) =>
    Number(!!prefs[b.id]?.pinned) - Number(!!prefs[a.id]?.pinned)
    || lastAtMs(b) - lastAtMs(a)
    || a.id.localeCompare(b.id));
}

/** True while an archived chat has no message newer than the seen marker. */
export function isArchivedHidden(
  pref: ChatOrderPref | undefined,
  lastAtMs: number,
  seenMs: number,
): boolean {
  return !!pref?.archived && lastAtMs <= seenMs;
}
