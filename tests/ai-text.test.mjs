import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanAiText } from "../lib/ai-text.ts";

test("removes emojis completely, keeps Malayalam words", () => {
  assert.equal(cleanAiText("ഹായ് 😊 സുഖമാണോ ⭐✨"), "ഹായ് സുഖമാണോ");
  assert.equal(
    cleanAiText("one 🔥 two ❤️‍🔥 family 👨‍👩‍👧‍👦 flag 🇮🇳 keycap 1️⃣ skin 👍🏽 check ✅"),
    "one two family flag keycap 1 skin check",
  );
  assert.equal(cleanAiText("😀😀"), "");
});

test("removes emoticons and markdown stars/symbols", () => {
  assert.equal(cleanAiText("Hello :-) <3 **bold** *ital*"), "Hello bold ital");
  assert.equal(
    cleanAiText("## Title\n- first\n- second `code` ~~gone~~ _soft_"),
    "Title\nfirst\nsecond code gone soft",
  );
  assert.equal(cleanAiText("[link](https://example.com) ![pic](x.png)"), "link pic");
  assert.equal(cleanAiText("| a | b |\n|---|---|"), "a b");
});

test("plain replies pass through unchanged", () => {
  assert.equal(cleanAiText("മലയാളം മറുപടി. രണ്ടാമത്തെ വരി."), "മലയാളം മറുപടി. രണ്ടാമത്തെ വരി.");
  assert.equal(cleanAiText("Step 1: open Settings. Step 2: tap Save."), "Step 1: open Settings. Step 2: tap Save.");
});
