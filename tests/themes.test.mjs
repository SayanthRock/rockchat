import assert from "node:assert/strict";
import test from "node:test";
import {
  THEME_PRESETS,
  CURATED_ACCENTS,
  DEFAULT_DARK_PRESET,
  DEFAULT_LIGHT_PRESET,
  getPreset,
  isHexColor,
  normalizeHex,
  readableAccentForeground,
  resolveActivePreset,
  resolveThemeMode,
  THEME_INIT_SCRIPT,
} from "../lib/themes.ts";

test("THEME_PRESETS has 9 unique iOS themes split 5 dark / 4 light", () => {
  assert.equal(THEME_PRESETS.length, 9);
  const ids = new Set(THEME_PRESETS.map((p) => p.id));
  assert.equal(ids.size, 9);
  assert.equal(THEME_PRESETS.filter((p) => p.mode === "dark").length, 5);
  assert.equal(THEME_PRESETS.filter((p) => p.mode === "light").length, 4);
  assert.equal(getPreset(DEFAULT_DARK_PRESET)?.mode, "dark");
  assert.equal(getPreset(DEFAULT_LIGHT_PRESET)?.mode, "light");
});

test("all preset accents and curated accents are valid hex colors", () => {
  for (const p of THEME_PRESETS) {
    assert.ok(isHexColor(p.accent), `${p.id}.accent invalid: ${p.accent}`);
    assert.ok(isHexColor(p.accent2), `${p.id}.accent2 invalid: ${p.accent2}`);
    assert.ok(isHexColor(p.bg), `${p.id}.bg invalid: ${p.bg}`);
  }
  for (const c of CURATED_ACCENTS) {
    assert.ok(isHexColor(c), `curated accent invalid: ${c}`);
  }
});

test("normalizeHex expands 3-char hex and lowercases", () => {
  assert.equal(normalizeHex("#0Af"), "#00aaff");
  assert.equal(normalizeHex("  #FF5E7E "), "#ff5e7e");
});

test("readableAccentForeground chooses dark ink on bright accents and white on dark accents", () => {
  assert.equal(readableAccentForeground("#0a84ff"), "#ffffff");
  assert.equal(readableAccentForeground("#007aff"), "#ffffff");
  assert.equal(readableAccentForeground("#5856d6"), "#ffffff");
  assert.equal(readableAccentForeground("#c95d28"), "#ffffff");
  assert.equal(readableAccentForeground("#ffc46b"), "#071019");
  assert.equal(readableAccentForeground("#64d2ff"), "#071019");
});

test("resolveThemeMode and resolveActivePreset match requested polarity", () => {
  assert.equal(resolveThemeMode("system", true), "light");
  assert.equal(resolveThemeMode("system", false), "dark");
  assert.equal(resolveThemeMode("dark", true), "dark");
  assert.equal(resolveThemeMode("light", false), "light");

  // Matching polarity keeps chosen preset
  assert.equal(resolveActivePreset("emerald", "dark").id, "emerald");
  assert.equal(resolveActivePreset("sand", "light").id, "sand");
  // Mismatched polarity cleanly falls back to matching default preset
  assert.equal(resolveActivePreset("emerald", "light").id, "porcelain");
  assert.equal(resolveActivePreset("sand", "dark").id, "sapphire");
});

test("THEME_INIT_SCRIPT covers every preset id", () => {
  for (const p of THEME_PRESETS) {
    assert.ok(THEME_INIT_SCRIPT.includes(`${p.id}:1`), `missing ${p.id} in THEME_INIT_SCRIPT`);
  }
});
