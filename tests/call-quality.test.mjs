import { test } from "node:test";
import assert from "node:assert/strict";
import {
  audioBitrate,
  audioConstraints,
  encodingForStep,
  initialQualityState,
  maxStep,
  nextQualityState,
  tuneSdp,
  videoConstraintLadder,
  VIDEO_LADDER,
} from "../lib/call-quality.ts";

const clean = { lossRatio: 0, jitterMs: 5, rttMs: 60, availableBitrate: 10_000_000, relay: false };

test("audio constraints enable full voice processing, mono 48k", () => {
  const a = audioConstraints();
  assert.deepEqual(a.echoCancellation, { ideal: true });
  assert.deepEqual(a.noiseSuppression, { ideal: true });
  assert.deepEqual(a.autoGainControl, { ideal: true });
  assert.deepEqual(a.channelCount, { ideal: 1 });
  assert.deepEqual(a.sampleRate, { ideal: 48000 });
});

test("video ladder starts HD and has no hard minimums that reject weak cameras", () => {
  const one = videoConstraintLadder("user", "one");
  assert.deepEqual(one[0].width, { ideal: 1920 });
  assert.deepEqual(one[0].height, { ideal: 1080 });
  const group = videoConstraintLadder("user", "group");
  assert.deepEqual(group[0].width, { ideal: 1280 });
  for (const rung of [...one, ...group]) {
    assert.equal(rung.width?.min, undefined);
    assert.equal(rung.height?.min, undefined);
  }
  assert.ok(one.length >= 4);
});

test("tuneSdp sets Opus FEC, no DTX, mono, bitrate ceiling; keeps other params", () => {
  const sdp = [
    "v=0",
    "m=audio 9 UDP/TLS/RTP/SAVPF 111 126",
    "a=rtpmap:111 opus/48000/2",
    "a=fmtp:111 minptime=10;useinbandfec=1",
    "a=rtpmap:126 telephone-event/8000",
    "a=fmtp:126 0-13",
    "m=video 9 UDP/TLS/RTP/SAVPF 96 97",
    "a=rtpmap:96 VP9/90000",
    "a=fmtp:96 profile-id=0",
    "a=rtpmap:97 rtx/90000",
    "a=fmtp:97 apt=96",
  ].join("\r\n");
  const out = tuneSdp(sdp, "one");
  assert.match(out, /a=fmtp:111 .*useinbandfec=1/);
  assert.match(out, /a=fmtp:111 .*usedtx=0/);
  assert.match(out, /a=fmtp:111 .*maxaveragebitrate=96000/);
  assert.match(out, /a=fmtp:111 .*stereo=0/);
  assert.match(out, /a=fmtp:126 0-13/);
  assert.match(out, /a=fmtp:96 .*profile-id=0/);
  assert.match(out, /a=fmtp:96 .*x-google-start-bitrate=1200/);
  assert.match(out, /a=fmtp:97 apt=96/);
  assert.doesNotMatch(out, /a=fmtp:97 .*x-google/);
  assert.match(tuneSdp(sdp, "group"), /maxaveragebitrate=64000/);
});

test("ladder caps: relay and group peers are capped below direct 1-1", () => {
  assert.equal(maxStep("one", false, 1), VIDEO_LADDER.length - 1);
  assert.ok(VIDEO_LADDER[maxStep("one", true, 1)] <= 2_200_000);
  assert.ok(maxStep("group", false, 5) < maxStep("group", false, 1));
  assert.ok(VIDEO_LADDER[maxStep("group", false, 5)] <= 450_000);
});

test("bad network downgrades fast, clean network upgrades slowly", () => {
  let s = { step: 6, goodStreak: 0 };
  s = nextQualityState(s, { ...clean, lossRatio: 0.2, availableBitrate: 0 }, "one", 1);
  assert.ok(s.step <= 4, `expected fast drop, got ${s.step}`);
  s = nextQualityState(s, { ...clean, availableBitrate: 300_000 }, "one", 1);
  assert.ok(VIDEO_LADDER[s.step] <= 300_000);
  let up = initialQualityState("one");
  const start = up.step;
  up = nextQualityState(up, clean, "one", 1);
  assert.equal(up.step, start, "one clean sample must not upgrade");
  up = nextQualityState(up, clean, "one", 1);
  up = nextQualityState(up, clean, "one", 1);
  assert.equal(up.step, start + 1);
});

test("encoding steps trade resolution/fps at the bottom, full at top", () => {
  assert.equal(encodingForStep(0).maxFramerate, 15);
  assert.ok(encodingForStep(0).scaleResolutionDownBy >= 4);
  assert.equal(encodingForStep(VIDEO_LADDER.length - 1).scaleResolutionDownBy, 1);
  assert.equal(encodingForStep(VIDEO_LADDER.length - 1).maxFramerate, 30);
});

test("audio bitrate protects voice, trims only under loss", () => {
  assert.equal(audioBitrate("one", 0), 96_000);
  assert.equal(audioBitrate("group", 0), 64_000);
  assert.ok(audioBitrate("one", 0.2) < audioBitrate("one", 0.05));
});
