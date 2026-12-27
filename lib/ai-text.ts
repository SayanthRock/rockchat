// ROCK AI replies must read and sound like a real chat message:
// plain text only — no emojis, no emoticons, no markdown symbols.
// This one cleaner is shared by the server reply, the web display,
// Copy, saved history and voice (browser speech + server TTS), so an
// emoji can never slip through one path while another strips it.
// The user's own emoji reactions are NOT touched by this function.

// Pictographs and every emoji building block: faces, hands, hearts,
// flags (regional indicators), keycaps, skin tones, ZWJ sequences,
// variation selectors, tag characters and symbol/dingbat blocks that
// older ranges missed (star U+2B50, sparkles, check marks, arrows...).
const EMOJI_RE =
  /[\p{Extended_Pictographic}\u{1F000}-\u{1FAFF}\u{1F1E6}-\u{1F1FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{25A0}-\u{25FF}\u{2194}-\u{2199}\u{21A9}-\u{21AA}\u{2934}-\u{2935}\u{3030}\u{303D}\u{3297}\u{3299}\u{203C}\u{2049}\u{2122}\u{2139}\u{24C2}\u{FE0E}\u{FE0F}\u{200D}\u{20E3}\u{E0020}-\u{E007F}]/gu;

// Plain-text emoticons a model may still type: :-) :) ;) :D <3 ^_^ etc.
const EMOTICON_RE =
  /(^|\s)(?:[:;=8xX][-o^']?[)D(\[|/\\]|[)D(\[][-o^']?[:;=]|<3|\^[_.-]\^|T[_.-]T|;_;)(?=$|[\s.,!?])/g;

export function cleanAiText(text: string): string {
  return (text || "")
    // Markdown images/links keep only their visible words.
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    // Code fences and inline code keep the code text, drop the ticks.
    .replace(/```[^\n]*\n?/g, "")
    .replace(/`{1,3}([^`]*)`{1,3}/g, "$1")
    // Bold / italic / strikethrough keep the words, drop the symbols.
    .replace(/\*\*\*([^*]+)\*\*\*/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,!?;:])/g, "$1$2")
    .replace(/~~([^~]+)~~/g, "$1")
    // Headings, quotes, list markers, horizontal rules, table rows.
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*(?:[-*_]\s*){3,}$/gm, "")
    .replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, "")
    .replace(/\|/g, " ")
    // Any HTML the model emitted.
    .replace(/<[^>]+>/g, "")
    // Emojis and emoticons, completely.
    .replace(EMOJI_RE, "")
    .replace(EMOTICON_RE, "$1")
    // Leftover markdown stars/backticks anywhere (e.g. "2 * 3" stays
    // readable as "2 3"; a star is never shown or spoken).
    .replace(/[*`]/g, "")
    // Tidy the gaps removal leaves behind.
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([.,!?;:])/g, "$1")
    .replace(/^[ \t]+|[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
