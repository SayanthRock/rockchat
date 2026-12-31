// Phone-contacts friends-finding, privacy-first.
//
// Raw contact names/numbers NEVER leave the device. A number is normalized
// to international digits on-device and SHA-256 hashed with an app prefix;
// only the hash is ever sent to Firestore (phoneIndex/{hash} -> {uid}).
// Only users who explicitly opt in with their own number are findable.
//
// Honest limit: phone numbers are a small space, so a hash can be guessed
// by trying likely numbers. Hashing stops raw upload/storage and casual
// reading; it is not anonymity. That is why opt-in + one-tap removal exist,
// and why the UI says this plainly. There is no SMS verification (paid),
// so a claim is unverified and first-claim wins (rules block overwriting
// another uid's hash).

export const PHONE_HASH_PREFIX = "rockchat-phone-v1:";
export const MAX_CONTACT_NUMBERS = 500;

/** Normalize one number to international digits, or "" if not plausible.
 *  "+91 98765 43210" -> "919876543210"; "09876543210" -> "919876543210";
 *  bare 10-digit numbers are treated as India (+91), the app's home base.
 *  Other countries must include their country code. */
export function normalizePhone(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  const hasPlus = trimmed.startsWith("+");
  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  if (!hasPlus && digits.startsWith("00") && digits.length > 4) digits = digits.slice(2);
  else if (!hasPlus && digits.length === 11 && digits.startsWith("0")) digits = "91" + digits.slice(1);
  else if (!hasPlus && digits.length === 10) digits = "91" + digits;
  if (digits.length < 8 || digits.length > 15) return "";
  return digits;
}

/** Candidate normalized forms for a contact number. Contacts are often
 *  saved without a country code, so a bare 10-digit number also yields the
 *  +91 form (normalizePhone already does that); a long digit string is
 *  tried as-is. Kept small so each contact costs at most 2 hash lookups. */
export function phoneCandidates(raw: string): string[] {
  const out = new Set<string>();
  const main = normalizePhone(raw);
  if (main) out.add(main);
  const digits = (raw || "").replace(/\D/g, "");
  if (digits.length >= 8 && digits.length <= 15 && !digits.startsWith("0")) out.add(digits);
  return [...out];
}

export async function phoneHash(normalizedDigits: string): Promise<string> {
  const data = new TextEncoder().encode(PHONE_HASH_PREFIX + normalizedDigits);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

/** Extract TEL values from a .vcf file's text. Names (FN/N) are ignored on
 *  purpose and never leave the device. */
export function parseVcfNumbers(text: string): string[] {
  const numbers: string[] = [];
  // Unfold vCard continuation lines, then take TEL...:value lines only.
  const unfolded = (text || "").replace(/\r?\n[ \t]/g, "");
  for (const line of unfolded.split(/\r?\n/)) {
    const m = line.match(/^TEL[^:]*:(.+)$/i);
    if (m) numbers.push(m[1].trim());
    if (numbers.length >= MAX_CONTACT_NUMBERS) break;
  }
  return numbers;
}

/** Split pasted text (one number per line/comma) into raw numbers. */
export function parsePastedNumbers(text: string): string[] {
  return (text || "")
    .split(/[\n,;]+/)
    .map(s => s.trim())
    .filter(Boolean)
    .slice(0, MAX_CONTACT_NUMBERS);
}
