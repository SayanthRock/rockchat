export type ThemeMode = "system" | "dark" | "light";
export type ResolvedTheme = "dark" | "light";

export type ThemePresetId =
  | "sapphire"
  | "porcelain"
  | "oled"
  | "emerald"
  | "nordic"
  | "sand"
  | "coral"
  | "lavender"
  | "ios27";

export type ThemePreset = {
  id: ThemePresetId;
  name: string;
  ml: string;
  tagline: string;
  mode: ResolvedTheme;
  accent: string;
  accent2: string;
  bg: string;
  canvasBg: string;
  panel: string;
  panel2: string;
  bubbleIn: string;
  auroraA: string;
  auroraB: string;
  auroraC: string;
  swatch: string;
};

/**
 * Curated iOS-grade themes for ROCK CHAT (dark + light).
 * Every preset pairs a cohesive surface canvas, frosted glass tint,
 * subtle ambient aurora, incoming bubble tone, and dual-stop accent.
 */
export const THEME_PRESETS: readonly ThemePreset[] = [
  {
    id: "sapphire",
    name: "Liquid Sapphire",
    ml: "സഫയർ",
    tagline: "Deep slate · Electric iOS Blue",
    mode: "dark",
    accent: "#0a84ff",
    accent2: "#5ac8fa",
    bg: "#070b14",
    canvasBg: "#070b14",
    panel: "#141a26",
    panel2: "#1e2738",
    bubbleIn: "#1f2738",
    auroraA: "rgba(10,132,255,0.22)",
    auroraB: "rgba(90,200,250,0.16)",
    auroraC: "rgba(88,86,214,0.14)",
    swatch: "linear-gradient(145deg, #0a84ff 0%, #5ac8fa 100%)",
  },
  {
    id: "porcelain",
    name: "Porcelain Day",
    ml: "പോർസലിൻ",
    tagline: "Crisp white · Apple HIG Blue",
    mode: "light",
    accent: "#007aff",
    accent2: "#32ade6",
    bg: "#f2f2f7",
    canvasBg: "#f2f2f7",
    panel: "#ffffff",
    panel2: "#e9ecf2",
    bubbleIn: "#e9e9ee",
    auroraA: "rgba(0,122,255,0.12)",
    auroraB: "rgba(50,173,230,0.12)",
    auroraC: "rgba(88,86,214,0.08)",
    swatch: "linear-gradient(145deg, #007aff 0%, #5ac8fa 100%)",
  },
  {
    id: "oled",
    name: "Midnight OLED",
    ml: "മിഡ്‌നൈറ്റ്",
    tagline: "True black · Titanium Blue",
    mode: "dark",
    accent: "#2997ff",
    accent2: "#64d2ff",
    bg: "#000000",
    canvasBg: "#000000",
    panel: "#121214",
    panel2: "#1c1c1f",
    bubbleIn: "#212124",
    auroraA: "rgba(41,151,255,0.14)",
    auroraB: "rgba(100,210,255,0.09)",
    auroraC: "rgba(255,255,255,0.04)",
    swatch: "linear-gradient(145deg, #1c1c1f 0%, #2997ff 100%)",
  },
  {
    id: "emerald",
    name: "Emerald Glass",
    ml: "എമറാൾഡ്",
    tagline: "Deep pine · Sea Mint Green",
    mode: "dark",
    accent: "#30d158",
    accent2: "#00c7be",
    bg: "#050d0a",
    canvasBg: "#050d0a",
    panel: "#101c17",
    panel2: "#182922",
    bubbleIn: "#182821",
    auroraA: "rgba(48,209,88,0.20)",
    auroraB: "rgba(0,199,190,0.16)",
    auroraC: "rgba(10,132,255,0.08)",
    swatch: "linear-gradient(145deg, #30d158 0%, #00c7be 100%)",
  },
  {
    id: "nordic",
    name: "Nordic Mist",
    ml: "നോർഡിക്",
    tagline: "Coastal air · Deep Teal",
    mode: "light",
    accent: "#0071a4",
    accent2: "#00a0b0",
    bg: "#eef4f7",
    canvasBg: "#eef4f7",
    panel: "#ffffff",
    panel2: "#e1ecf1",
    bubbleIn: "#e3edf2",
    auroraA: "rgba(0,113,164,0.12)",
    auroraB: "rgba(48,176,199,0.13)",
    auroraC: "rgba(52,199,89,0.08)",
    swatch: "linear-gradient(145deg, #0071a4 0%, #30b0c7 100%)",
  },
  {
    id: "sand",
    name: "Warm Sand",
    ml: "സാൻഡ്",
    tagline: "Alabaster linen · Terracotta",
    mode: "light",
    accent: "#c95d28",
    accent2: "#e68a3e",
    bg: "#f6f1ea",
    canvasBg: "#f6f1ea",
    panel: "#fffcf8",
    panel2: "#ece4d9",
    bubbleIn: "#ebe3d8",
    auroraA: "rgba(230,138,62,0.15)",
    auroraB: "rgba(201,93,40,0.10)",
    auroraC: "rgba(255,204,128,0.14)",
    swatch: "linear-gradient(145deg, #c95d28 0%, #f0a156 100%)",
  },
  {
    id: "coral",
    name: "Sunset Coral",
    ml: "കോറൽ",
    tagline: "Velvet dusk · Warm Coral",
    mode: "dark",
    accent: "#ff5e7e",
    accent2: "#ff9f43",
    bg: "#10090e",
    canvasBg: "#10090e",
    panel: "#1c1319",
    panel2: "#2a1d26",
    bubbleIn: "#291c25",
    auroraA: "rgba(255,94,126,0.20)",
    auroraB: "rgba(255,159,67,0.16)",
    auroraC: "rgba(191,90,242,0.10)",
    swatch: "linear-gradient(145deg, #ff5e7e 0%, #ff9f43 100%)",
  },
  {
    id: "lavender",
    name: "Alpine Iris",
    ml: "ഐറിസ്",
    tagline: "Pearlescent · Crisp Indigo",
    mode: "light",
    accent: "#5856d6",
    accent2: "#7d6af0",
    bg: "#f3f1f9",
    canvasBg: "#f3f1f9",
    panel: "#ffffff",
    panel2: "#e8e4f5",
    bubbleIn: "#e9e6f4",
    auroraA: "rgba(88,86,214,0.13)",
    auroraB: "rgba(125,106,240,0.11)",
    auroraC: "rgba(255,94,126,0.08)",
    swatch: "linear-gradient(145deg, #5856d6 0%, #9b87f5 100%)",
  },
  {
    id: "ios27",
    name: "iOS 27 Liquid",
    ml: "ഐഒഎസ് 27",
    tagline: "New iOS glass · Aurora Blue",
    mode: "dark",
    accent: "#0a84ff",
    accent2: "#64d2ff",
    bg: "#05070d",
    canvasBg: "#05070d",
    panel: "#161c28",
    panel2: "#202938",
    bubbleIn: "#232d3f",
    auroraA: "rgba(10,132,255,0.26)",
    auroraB: "rgba(100,210,255,0.18)",
    auroraC: "rgba(191,90,242,0.16)",
    swatch: "linear-gradient(145deg, #0a84ff 0%, #64d2ff 55%, #bf5af2 100%)",
  },
] as const;

export const DEFAULT_DARK_PRESET: ThemePresetId = "sapphire";
export const DEFAULT_LIGHT_PRESET: ThemePresetId = "porcelain";

export const CURATED_ACCENTS: readonly string[] = [
  "#0a84ff",
  "#30d158",
  "#5856d6",
  "#ff5e7e",
  "#ff9f43",
  "#00a0b0",
];

export function isHexColor(value: string | null | undefined): value is string {
  return typeof value === "string" && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim());
}

export function normalizeHex(hex: string): string {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3) {
    return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`.toLowerCase();
  }
  return `#${clean.slice(0, 6)}`.toLowerCase();
}

export function hexToRgb(hex: string): [number, number, number] {
  const norm = normalizeHex(hex).slice(1);
  return [
    parseInt(norm.slice(0, 2), 16),
    parseInt(norm.slice(2, 4), 16),
    parseInt(norm.slice(4, 6), 16),
  ];
}

/**
 * Relative luminance per WCAG 2.1 (sRGB linearized).
 */
export function relativeLuminance(hex: string): number {
  const channels = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/**
 * Picks crisp readable foreground text color (#061019 or #ffffff) on top of
 * any user-selected accent swatch or custom color picker value.
 */
export function readableAccentForeground(hex: string): string {
  if (!isHexColor(hex)) return "#ffffff";
  return relativeLuminance(hex) > 0.44 ? "#071019" : "#ffffff";
}

export function getPreset(id: string | null | undefined): ThemePreset | undefined {
  return THEME_PRESETS.find((p) => p.id === id);
}

export function findPresetForAccent(accent: string, mode?: ResolvedTheme): ThemePreset | undefined {
  if (!isHexColor(accent)) return undefined;
  const norm = normalizeHex(accent);
  return THEME_PRESETS.find(
    (p) => normalizeHex(p.accent) === norm && (!mode || p.mode === mode)
  );
}

export function resolveThemeMode(mode: ThemeMode, prefersLight: boolean): ResolvedTheme {
  if (mode === "light" || mode === "dark") return mode;
  return prefersLight ? "light" : "dark";
}

/**
 * Returns the effective theme preset matching user's chosen preset ID,
 * automatically falling back to the matching default polarity when the
 * user explicitly flips dark/light or follows the OS scheme.
 */
export function resolveActivePreset(
  presetId: string | null | undefined,
  resolved: ResolvedTheme
): ThemePreset {
  const found = getPreset(presetId);
  if (found && found.mode === resolved) return found;
  return getPreset(resolved === "light" ? DEFAULT_LIGHT_PRESET : DEFAULT_DARK_PRESET)!;
}

/**
 * Applies full theme tokens to `document.documentElement` and keeps
 * `<meta name="color-scheme">` and `<meta name="theme-color">` in sync.
 */
export function applyThemeToDocument(opts: {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  presetId?: string | null;
  accent?: string | null;
}): ThemePreset {
  const root = document.documentElement;
  const preset = resolveActivePreset(opts.presetId, opts.resolved);
  const customAccent = isHexColor(opts.accent) ? normalizeHex(opts.accent) : preset.accent;
  const usesPresetAccent = normalizeHex(customAccent) === normalizeHex(preset.accent);
  const accent2 = usesPresetAccent ? preset.accent2 : customAccent;
  const accentFg = readableAccentForeground(customAccent);
  const [ar, ag, ab] = hexToRgb(customAccent);

  root.dataset.theme = opts.resolved;
  root.dataset.preset = preset.id;
  root.style.setProperty("--accent", customAccent);
  root.style.setProperty("--accent2", accent2);
  root.style.setProperty("--accent-fg", accentFg);
  root.style.setProperty("--accent-rgb", `${ar}, ${ag}, ${ab}`);
  root.style.setProperty("--ios-blue", customAccent);
  root.style.setProperty(
    "--accent-grad",
    usesPresetAccent
      ? `linear-gradient(145deg, ${preset.accent} 0%, ${preset.accent2} 100%)`
      : `linear-gradient(145deg, color-mix(in srgb, ${customAccent} 88%, #ffffff 12%) 0%, color-mix(in srgb, ${customAccent} 86%, #000000 14%) 100%)`
  );
  root.style.setProperty(
    "--accent-soft",
    `rgba(${ar}, ${ag}, ${ab}, ${opts.resolved === "light" ? "0.13" : "0.22"})`
  );
  root.style.setProperty(
    "--accent-glow",
    `rgba(${ar}, ${ag}, ${ab}, ${opts.resolved === "light" ? "0.24" : "0.34"})`
  );

  // Sync <meta name="color-scheme"> ("light dark" follows OS, explicit pins).
  const schemeContent = opts.mode === "system" ? "light dark" : opts.mode;
  let schemeMeta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!schemeMeta) {
    schemeMeta = document.createElement("meta");
    schemeMeta.name = "color-scheme";
    document.head.appendChild(schemeMeta);
  }
  schemeMeta.content = schemeContent;

  // Sync browser/status bar tint for native iOS Safari/PWA feel.
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    m.content = preset.canvasBg;
  });

  return preset;
}

/**
 * Tiny inline script executed before React hydration to eliminate FOUC.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var d=document.documentElement;var m=localStorage.getItem("rockchat-theme")||"system";var p=localStorage.getItem("rockchat-preset")||"";var a=localStorage.getItem("rockchat-accent")||"";var light=window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches;var r=(m==="light"||m==="dark")?m:(light?"light":"dark");var darkPresets={sapphire:1,oled:1,emerald:1,coral:1,ios27:1};var lightPresets={porcelain:1,nordic:1,sand:1,lavender:1};if(r==="dark"&&!darkPresets[p])p="sapphire";if(r==="light"&&!lightPresets[p])p="porcelain";d.dataset.theme=r;d.dataset.preset=p;if(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(a))d.style.setProperty("--accent",a);var mc=document.querySelector('meta[name="color-scheme"]');if(mc)mc.content=m==="system"?"light dark":m;}catch(e){}})();`;
