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


// Standalone labels for Hindi/Tamil/Telugu/Kannada (v2.9.79): bilingual
// "Malayalam · English" chrome and standalone English labels are shown in
// the chosen language instead of falling back to English.
const LANG_LABELS: Record<string, Record<string, string>> = {
  hi: {Calls:"कॉल",Settings:"सेटिंग्स",Home:"होम",Chat:"चैट",Chats:"चैट",Story:"स्टोरी",Stories:"स्टोरी",Contacts:"संपर्क",Profile:"प्रोफ़ाइल",Logout:"लॉगआउट",Admin:"एडमिन",Feed:"फ़ीड",Close:"बंद करें",Search:"खोजें",Send:"भेजें",Cancel:"रद्द करें",Save:"सहेजें",Delete:"मिटाएँ",online:"ऑनलाइन",Online:"ऑनलाइन","Call now":"अभी कॉल करें",Recent:"हाल का","Your story":"आपकी स्टोरी",Language:"भाषा","App language":"ऐप भाषा",Notifications:"सूचनाएँ",Messages:"संदेश",Groups:"समूह",Status:"स्टेटस",Highlights:"हाइलाइट",About:"बारे में","My profile":"मेरी प्रोफ़ाइल",Support:"सहायता",Voice:"वॉइस",Video:"वीडियो",Again:"फिर से","Seen by":"देखा गया",Back:"वापस",Next:"अगला",Previous:"पिछला",Accept:"स्वीकार करें",Reject:"अस्वीकार करें",Ban:"बैन करें",Unban:"बैन हटाएँ",Dismiss:"हटाएँ",People:"लोग",Channels:"चैनल",Members:"सदस्य",You:"आप",Loading:"लोड हो रहा है","Download App":"ऐप डाउनलोड करें"},
  ta: {Calls:"அழைப்புகள்",Settings:"அமைப்புகள்",Home:"முகப்பு",Chat:"அரட்டை",Chats:"அரட்டைகள்",Story:"கதை",Stories:"கதைகள்",Contacts:"தொடர்புகள்",Profile:"சுயவிவரம்",Logout:"வெளியேறு",Admin:"நிர்வாகி",Feed:"ஊட்டம்",Close:"மூடு",Search:"தேடு",Send:"அனுப்பு",Cancel:"ரத்து செய்",Save:"சேமி",Delete:"அழி",online:"ஆன்லைன்",Online:"ஆன்லைன்","Call now":"இப்போது அழை",Recent:"சமீபத்திய","Your story":"உங்கள் கதை",Language:"மொழி","App language":"ஆப் மொழி",Notifications:"அறிவிப்புகள்",Messages:"செய்திகள்",Groups:"குழுக்கள்",Status:"நிலை",Highlights:"சிறப்பம்சங்கள்",About:"பற்றி","My profile":"என் சுயவிவரம்",Support:"ஆதரவு",Voice:"குரல்",Video:"வீடியோ",Again:"மீண்டும்","Seen by":"பார்த்தவர்கள்",Back:"பின்",Next:"அடுத்த",Previous:"முந்தைய",Accept:"ஏற்றுக்கொள்",Reject:"நிராகரி",Ban:"தடை செய்",Unban:"தடை நீக்கு",Dismiss:"நீக்கு",People:"மக்கள்",Channels:"சேனல்கள்",Members:"உறுப்பினர்கள்",You:"நீங்கள்",Loading:"ஏற்றுகிறது","Download App":"ஆப்பைப் பதிவிறக்கு"},
  te: {Calls:"కాల్స్",Settings:"సెట్టింగ్స్",Home:"హోమ్",Chat:"చాట్",Chats:"చాట్‌లు",Story:"స్టోరీ",Stories:"స్టోరీలు",Contacts:"కాంటాక్ట్స్",Profile:"ప్రొఫైల్",Logout:"లాగౌట్",Admin:"అడ్మిన్",Feed:"ఫీడ్",Close:"మూసివేయండి",Search:"వెతకండి",Send:"పంపండి",Cancel:"రద్దు చేయండి",Save:"సేవ్ చేయండి",Delete:"తొలగించండి",online:"ఆన్‌లైన్",Online:"ఆన్‌లైన్","Call now":"ఇప్పుడు కాల్ చేయండి",Recent:"ఇటీవలి","Your story":"మీ స్టోరీ",Language:"భాష","App language":"యాప్ భాష",Notifications:"నోటిఫికేషన్‌లు",Messages:"సందేశాలు",Groups:"గ్రూపులు",Status:"స్టేటస్",Highlights:"హైలైట్‌లు",About:"గురించి","My profile":"నా ప్రొఫైల్",Support:"సహాయం",Voice:"వాయిస్",Video:"వీడియో",Again:"మళ్లీ","Seen by":"చూసినవారు",Back:"వెనుకకు",Next:"తదుపరి",Previous:"మునుపటి",Accept:"అంగీకరించండి",Reject:"తిరస్కరించండి",Ban:"బ్యాన్ చేయండి",Unban:"బ్యాన్ తీసివేయండి",Dismiss:"తీసివేయండి",People:"వ్యక్తులు",Channels:"ఛానెల్‌లు",Members:"సభ్యులు",You:"మీరు",Loading:"లోడ్ అవుతోంది","Download App":"యాప్ డౌన్‌లోడ్ చేయండి"},
  kn: {Calls:"ಕರೆಗಳು",Settings:"ಸೆಟ್ಟಿಂಗ್‌ಗಳು",Home:"ಮುಖಪುಟ",Chat:"ಚಾಟ್",Chats:"ಚಾಟ್‌ಗಳು",Story:"ಸ್ಟೋರಿ",Stories:"ಸ್ಟೋರಿಗಳು",Contacts:"ಸಂಪರ್ಕಗಳು",Profile:"ಪ್ರೊಫೈಲ್",Logout:"ಲಾಗೌಟ್",Admin:"ನಿರ್ವಾಹಕ",Feed:"ಫೀಡ್",Close:"ಮುಚ್ಚಿ",Search:"ಹುಡುಕಿ",Send:"ಕಳುಹಿಸಿ",Cancel:"ರದ್ದುಗೊಳಿಸಿ",Save:"ಉಳಿಸಿ",Delete:"ಅಳಿಸಿ",online:"ಆನ್‌ಲೈನ್",Online:"ಆನ್‌ಲೈನ್","Call now":"ಈಗ ಕರೆ ಮಾಡಿ",Recent:"ಇತ್ತೀಚಿನ","Your story":"ನಿಮ್ಮ ಸ್ಟೋರಿ",Language:"ಭಾಷೆ","App language":"ಆಪ್ ಭಾಷೆ",Notifications:"ಅಧಿಸೂಚನೆಗಳು",Messages:"ಸಂದೇಶಗಳು",Groups:"ಗುಂಪುಗಳು",Status:"ಸ್ಥಿತಿ",Highlights:"ಹೈಲೈಟ್‌ಗಳು",About:"ಬಗ್ಗೆ","My profile":"ನನ್ನ ಪ್ರೊಫೈಲ್",Support:"ಬೆಂಬಲ",Voice:"ಧ್ವನಿ",Video:"ವೀಡಿಯೊ",Again:"ಮತ್ತೆ","Seen by":"ನೋಡಿದವರು",Back:"ಹಿಂದೆ",Next:"ಮುಂದಿನ",Previous:"ಹಿಂದಿನ",Accept:"ಸ್ವೀಕರಿಸಿ",Reject:"ತಿರಸ್ಕರಿಸಿ",Ban:"ನಿಷೇಧಿಸಿ",Unban:"ನಿಷೇಧ ತೆಗೆದುಹಾಕಿ",Dismiss:"ತೆಗೆದುಹಾಕಿ",People:"ಜನರು",Channels:"ಚಾನೆಲ್‌ಗಳು",Members:"ಸದಸ್ಯರು",You:"ನೀವು",Loading:"ಲೋಡ್ ಆಗುತ್ತಿದೆ","Download App":"ಆಪ್ ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ"},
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
  const dict = LANG_LABELS[lang];
  if (dict) {
    if (dict[trimmed]) return text.replace(trimmed, dict[trimmed]);
    const en = ML_TO_EN[trimmed];
    if (en && dict[en]) return text.replace(trimmed, dict[en]);
    const parts = text.split(SEP).map(p=>p.trim()).filter(Boolean);
    if (parts.length > 1) {
      const out = [...new Set(parts.map(p => dict[p] || (ML_TO_EN[p] && dict[ML_TO_EN[p]]) || (!ML.test(p) ? p : "")).filter(Boolean))];
      if (out.length) return clean(out.join(" · "));
    }
    if (!ML.test(text)) return text;
  }
  // English: no Malayalam script in UI chrome.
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
  document.documentElement.lang = lang;
  document.documentElement.dir = "ltr"; // en/ml/hi/ta/te/kn are all LTR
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
