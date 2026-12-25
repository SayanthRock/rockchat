// UI language filter (v2.9.18).
// Many labels in the app are hardcoded bilingual ("കോളുകൾ · Calls").
// When the user picks English, Malayalam script must disappear from UI
// chrome; when they pick Malayalam, the English half of bilingual labels
// is dropped. User content (messages, names, bios, story/post text) is
// never touched: those subtrees are excluded, and a standalone Malayalam
// string with no known translation is left as-is (likely a person's name).

const ML = /[\u0d00-\u0d7f]/;

// Standalone Malayalam UI labels -> English (bottom nav, buttons, toasts).
const ML_TO_EN: Record<string, string> = {
  "കോളുകൾ": "Calls", "സെറ്റിംഗ്സ്": "Settings", "ഹോം": "Home", "ചാറ്റ്": "Chat",
  "ചാറ്റുകൾ": "Chats", "സ്റ്റോറി": "Story", "സ്റ്റോറികൾ": "Stories",
  "കോൺടാക്ടുകൾ": "Contacts", "പ്രൊഫൈൽ": "Profile", "ലോഗൗട്ട്": "Logout",
  "അഡ്മിൻ": "Admin", "ഫീഡ്": "Feed", "വീണ്ടും": "Again", "കണ്ടവർ": "Seen by",
  "അടയ്ക്കൂ": "Close", "തിരയൂ": "Search", "അയക്കൂ": "Send", "റദ്ദാക്കൂ": "Cancel",
  "സേവ് ചെയ്യൂ": "Save", "ഡിലീറ്റ്": "Delete", "ഓൺലൈൻ": "online",
  "ഇപ്പോൾ വിളിക്കൂ": "Call now", "അടുത്തിടെ": "Recent",
  "നിങ്ങളുടെ സ്റ്റോറി": "Your story", "ഭാഷ": "Language", "ആപ്പ് ഭാഷ": "App language",
  "അറിയിപ്പുകൾ": "Notifications", "സന്ദേശങ്ങൾ": "Messages", "ഗ്രൂപ്പുകൾ": "Groups",
  "സ്റ്റാറ്റസ്": "Status", "ഹൈലൈറ്റ്സ്": "Highlights", "ഉണ്ടാക്കിയത്": "About",
  "എന്റെ പ്രൊഫൈൽ": "My profile", "സഹായം ചോദിക്കൂ": "Ask for help",
  "സപ്പോർട്ട്": "Support", "വോയ്സ്": "Voice", "വീഡിയോ": "Video",
};
// Standalone English UI labels -> Malayalam.
const EN_TO_ML: Record<string, string> = {
  Calls: "കോളുകൾ", Settings: "സെറ്റിംഗ്സ്", Home: "ഹോം", Chat: "ചാറ്റ്",
  Chats: "ചാറ്റുകൾ", Story: "സ്റ്റോറി", Stories: "സ്റ്റോറികൾ",
  Contacts: "കോൺടാക്ടുകൾ", Profile: "പ്രൊഫൈൽ", Logout: "ലോഗൗട്ട്",
  Voice: "വോയ്സ്", Video: "വീഡിയോ", Highlights: "ഹൈലൈറ്റ്സ്",
  "Call now": "ഇപ്പോൾ വിളിക്കൂ", "Recent calls": "അടുത്തിടെ വിളിച്ചവ",
  "Your story": "നിങ്ങളുടെ സ്റ്റോറി", "Seen by": "കണ്ടവർ", Close: "അടയ്ക്കൂ",
  Search: "തിരയൂ", Send: "അയക്കൂ", Cancel: "റദ്ദാക്കൂ", Delete: "ഡിലീറ്റ്",
  online: "ഓൺലൈൻ", Language: "ഭാഷ", "App language": "ആപ്പ് ഭാഷ",
  Notifications: "അറിയിപ്പുകൾ", "Download App": "App download ചെയ്യൂ",
  "Swipe sideways · tap a card to open": "വശങ്ങളിലേക്ക് swipe ചെയ്യൂ · തൊട്ട് തുറക്കൂ",
};

const SEP = /\s*[·/—–|]\s*/;

function clean(s: string): string {
  return s.replace(/\s{2,}/g, " ").replace(/^[\s·/—–|,:-]+|[\s·/—–|,:-]+$/g, "").trim();
}

export function filterUiText(text: string, lang: string): string {
  if (!text || !text.trim()) return text;
  const trimmed = text.trim();
  if (lang === "ml") {
    if (EN_TO_ML[trimmed]) return text.replace(trimmed, EN_TO_ML[trimmed]);
    if (!ML.test(text)) return text;
    const parts = [...new Set(text.split(SEP).map(p=>p.trim()).filter(p => ML.test(p)))];
    const out = clean(parts.join(" · "));
    return out || text;
  }
  // English (and hi/ta/te/kn, whose STR tables cover main labels):
  // no Malayalam script in UI chrome.
  if (!ML.test(text)) return text;
  if (ML_TO_EN[trimmed]) return text.replace(trimmed, ML_TO_EN[trimmed]);
  const parts = [...new Set(text.split(SEP).map(p=>p.trim()).filter(p => p && !ML.test(p)))];
  if (parts.length) {
    const out = clean(parts.join(" · "));
    if (out) return text.startsWith(" ") ? ` ${out} ` : out;
  }
  // Mixed single segment, e.g. "Story-ക്ക് music ചേർക്കൂ" with no separator:
  // strip Malayalam words; keep the rest if anything meaningful remains.
  const stripped = clean(text.replace(/[\u0d00-\u0d7f]+/g, " ").replace(/[-–—]\s*$/, ""));
  if (/[A-Za-z]{2,}/.test(stripped)) return stripped;
  return text; // likely user content / a name — leave it
}

const SKIP = [
  ".bubble", ".message-row", ".conversation-copy", ".story-mini-text",
  ".story-card-name", ".story-card-text", ".lang-btn", ".post-body",
  ".profile-bio", "[data-user-content]", "textarea", "input", "select",
  "script", "style",
].join(",");

const origText = new WeakMap<Text, string>();
const lastText = new WeakMap<Text, string>();
const origAttr = new WeakMap<Element, Map<string, string>>();
const lastAttr = new WeakMap<Element, Map<string, string>>();

function applyToText(node: Text, lang: string) {
  const parent = node.parentElement;
  if (!parent || parent.closest(SKIP)) return;
  const cur = node.nodeValue || "";
  if (lastText.get(node) !== cur) origText.set(node, cur); // React wrote new text
  const orig = origText.get(node) ?? cur;
  const out = filterUiText(orig, lang);
  lastText.set(node, out);
  if (out !== cur) node.nodeValue = out;
}

function applyToAttrs(el: Element, lang: string) {
  if (el.closest(SKIP) && el.tagName !== "INPUT") return;
  for (const attr of ["placeholder", "title", "aria-label"]) {
    const cur = el.getAttribute(attr);
    if (cur == null) continue;
    let om = origAttr.get(el); if (!om) { om = new Map(); origAttr.set(el, om); }
    let lm = lastAttr.get(el); if (!lm) { lm = new Map(); lastAttr.set(el, lm); }
    if (lm.get(attr) !== cur) om.set(attr, cur);
    const out = filterUiText(om.get(attr) ?? cur, lang);
    lm.set(attr, out);
    if (out !== cur) el.setAttribute(attr, out);
  }
}

function walk(root: Node, lang: string) {
  if (root.nodeType === Node.TEXT_NODE) { applyToText(root as Text, lang); return; }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const el = root as Element;
  if (el.closest(SKIP) && el.tagName !== "INPUT") return;
  applyToAttrs(el, lang);
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  nodes.forEach(n => applyToText(n, lang));
  el.querySelectorAll("[placeholder],[title],[aria-label]").forEach(e => applyToAttrs(e, lang));
}

/** Apply the language filter now and keep it applied as React re-renders. */
export function applyUiLanguage(lang: string): () => void {
  walk(document.body, lang);
  let queued = false;
  let pending: MutationRecord[] = [];
  const obs = new MutationObserver(muts => {
    pending.push(...muts);
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const muts = pending; pending = [];
      obs.disconnect();
      for (const m of muts) {
        if (m.type === "characterData") applyToText(m.target as Text, lang);
        else if (m.type === "attributes") applyToAttrs(m.target as Element, lang);
        else m.addedNodes.forEach(n => walk(n, lang));
      }
      obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "title", "aria-label"] });
    });
  });
  obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "title", "aria-label"] });
  return () => obs.disconnect();
}
