// Shared search matching for ROCK CHAT (web). Native mirrors this logic
// in Logic.kt so website and app search the same way.
//
// Malayalam/English friendly: NFKC + case fold, Latin accents stripped,
// zero-width joiner/non-joiner and Malayalam chillu variants folded, so
// "സയന്ത്", "സയന്ത്‌" and "Sayanth" style typing still finds people.
// A query matches when every word in it appears somewhere in the fields
// (word order does not matter), which makes "rock sayanth" work.

const CHILLU: Record<string, string> = {
  "\u0D7A": "\u0D23\u0D4D", // ൺ -> ണ്
  "\u0D7B": "\u0D28\u0D4D", // ൻ -> ന്
  "\u0D7C": "\u0D30\u0D4D", // ർ -> ര്
  "\u0D7D": "\u0D32\u0D4D", // ൽ -> ല്
  "\u0D7E": "\u0D33\u0D4D", // ൾ -> ള്
  "\u0D7F": "\u0D15\u0D4D", // ൿ -> ക്
};

export function normalizeSearch(value: string): string {
  let s = (value || "").normalize("NFKC").toLowerCase();
  for (const [from, to] of Object.entries(CHILLU)) s = s.split(from).join(to);
  s = s
    .replace(/[\u200B-\u200D\uFEFF]/g, "") // zero-width chars
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // Latin accents only (Malayalam signs are outside this range)
    .replace(/^@+/, "")
    .replace(/\s+/g, " ")
    .trim();
  return s;
}

export function searchTokens(query: string): string[] {
  const n = normalizeSearch(query);
  return n ? n.split(" ").filter(Boolean) : [];
}

/** Every query word must appear in at least one field. Empty query matches. */
export function matchesSearch(query: string, fields: (string | undefined | null)[]): boolean {
  const tokens = searchTokens(query);
  if (!tokens.length) return true;
  const hay = fields.map(f => normalizeSearch(f || "")).join(" \n ");
  return tokens.every(t => hay.includes(t.replace(/^@+/, "")));
}

/**
 * Rank score, higher is better: exact username > username prefix >
 * name prefix > word prefix > anywhere. Used to sort people results so
 * the exact @handle the user typed comes first.
 */
export function searchScore(query: string, name?: string | null, username?: string | null): number {
  const q = normalizeSearch(query).replace(/^@+/, "");
  if (!q) return 0;
  const un = normalizeSearch(username || "").replace(/^@+/, "");
  const nm = normalizeSearch(name || "");
  if (un && un === q) return 100;
  if (un && un.startsWith(q)) return 80;
  if (nm.startsWith(q)) return 70;
  if (nm.split(" ").some(w => w.startsWith(q))) return 60;
  if (un.includes(q)) return 50;
  if (nm.includes(q)) return 40;
  return 10;
}

/** Generic previews that must never be content-searched (privacy). */
const GENERIC_PREVIEWS = new Set([
  "zap",
  "view-once photo",
  "disappearing message",
  "encrypted message",
  "attachment",
]);

export function isGenericPreview(text?: string | null): boolean {
  return GENERIC_PREVIEWS.has(normalizeSearch(text || ""));
}
