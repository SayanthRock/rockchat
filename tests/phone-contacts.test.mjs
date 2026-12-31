import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizePhone,
  parsePastedNumbers,
  parseVcfNumbers,
  phoneCandidates,
  phoneHash,
} from "../lib/phone-contacts.ts";

test("normalizePhone handles +91, trunk 0, bare 10-digit, other countries", () => {
  assert.equal(normalizePhone("+91 98765 43210"), "919876543210");
  assert.equal(normalizePhone("09876543210"), "919876543210");
  assert.equal(normalizePhone("9876543210"), "919876543210");
  assert.equal(normalizePhone("0091 98765 43210"), "919876543210");
  assert.equal(normalizePhone("+1 (415) 555-0132"), "14155550132");
  assert.equal(normalizePhone("123"), "");
  assert.equal(normalizePhone(""), "");
});

test("candidates include the +91 form for bare Indian numbers", () => {
  assert.ok(phoneCandidates("9876543210").includes("919876543210"));
  assert.deepEqual(phoneCandidates(""), []);
});

test("hash is stable 64-hex and format-independent", async () => {
  const a = await phoneHash(normalizePhone("+91 98765 43210"));
  const b = await phoneHash(normalizePhone("09876543210"));
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, await phoneHash(normalizePhone("+91 98765 43211")));
});

test("vcf parsing takes TEL only, ignores names", () => {
  const vcf = [
    "BEGIN:VCARD",
    "FN:Secret Name",
    "TEL;TYPE=CELL:+91 98765 43210",
    "EMAIL:someone@example.com",
    "END:VCARD",
    "BEGIN:VCARD",
    "FN:Other Person",
    "TEL:098765 43211",
    "END:VCARD",
  ].join("\n");
  assert.deepEqual(parseVcfNumbers(vcf), ["+91 98765 43210", "098765 43211"]);
});

test("pasted numbers split per line/comma", () => {
  assert.deepEqual(parsePastedNumbers("+91 98765 43210\n9123456789, 123"), [
    "+91 98765 43210",
    "9123456789",
    "123",
  ]);
});
