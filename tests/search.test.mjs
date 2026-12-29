import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesSearch, normalizeSearch, searchScore, isGenericPreview } from "../lib/search.ts";

test("username with @ and case matches", () => {
  assert.equal(matchesSearch("@SayanthRock", ["Sayanth S", "@sayanthrock"]), true);
  assert.equal(matchesSearch("sayanthrock", ["@sayanthrock"]), true);
});

test("multi-word query, any order", () => {
  assert.equal(matchesSearch("rock sayanth", ["Sayanth Rock"]), true);
  assert.equal(matchesSearch("rock nobody", ["Sayanth Rock"]), false);
});

test("malayalam chillu and zero-width variants match", () => {
  assert.equal(matchesSearch("അവന്", ["അവൻ"]), true);
  assert.equal(matchesSearch("അവൻ", ["അവന്\u200d"]), true);
  assert.equal(normalizeSearch("  ROCK   Chat "), "rock chat");
});

test("latin accents fold", () => {
  assert.equal(matchesSearch("cafe", ["Café"]), true);
});

test("exact username ranks first", () => {
  const exact = searchScore("@sayanth", "Someone", "sayanth");
  const prefix = searchScore("@sayanth", "Sayanth Rock", "sayanthrock");
  const name = searchScore("@sayanth", "Sayanth", "other");
  assert.ok(exact > prefix && prefix > name);
});

test("generic previews are not content", () => {
  assert.equal(isGenericPreview("View-once photo"), true);
  assert.equal(isGenericPreview("Encrypted message"), true);
  assert.equal(isGenericPreview("hello there"), false);
});

test("empty query matches everything", () => {
  assert.equal(matchesSearch("  ", ["anything"]), true);
});
