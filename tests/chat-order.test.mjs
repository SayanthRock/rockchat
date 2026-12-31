import { test } from "node:test";
import assert from "node:assert/strict";
import { isArchivedHidden, sortChatsByActivity } from "../lib/chat-order.ts";

const room = (id, lastAtMs) => ({ id, lastAtMs });
const at = (r) => r.lastAtMs;

test("newest message chat moves to the top", () => {
  const rooms = [room("old", 100), room("newest", 300), room("middle", 200)];
  assert.deepEqual(
    sortChatsByActivity(rooms, {}, at).map((r) => r.id),
    ["newest", "middle", "old"],
  );
  // Input order is not mutated.
  assert.deepEqual(rooms.map((r) => r.id), ["old", "newest", "middle"]);
});

test("pinned chats stay first, newest first inside each group", () => {
  const rooms = [room("new", 900), room("pin-old", 100), room("pin-new", 500)];
  const prefs = { "pin-old": { pinned: true }, "pin-new": { pinned: true } };
  assert.deepEqual(
    sortChatsByActivity(rooms, prefs, at).map((r) => r.id),
    ["pin-new", "pin-old", "new"],
  );
});

test("archived chat surfaces again on a newer message", () => {
  assert.equal(isArchivedHidden({ archived: true }, 100, 100), true);
  assert.equal(isArchivedHidden({ archived: true }, 101, 100), false);
  assert.equal(isArchivedHidden({ archived: false }, 101, 100), false);
  assert.equal(isArchivedHidden(undefined, 101, 100), false);
});
