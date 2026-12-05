import assert from "node:assert/strict";
import { hydrateState } from "../src/storage/hydrate.ts";
import { emptyState, type AppState, type Video } from "../src/storage/types.ts";
import {
  REFRESH_COOLDOWN_MS,
  foldRemote,
  hasUnsavedChanges,
  shouldRefresh,
} from "../src/storage/useLibrarySync.ts";

function video(id: string): Video {
  return { id, title: id, channelTitle: "ch", thumbnailUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
}

function library(): AppState {
  return {
    videos: { a: video("a"), b: video("b"), c: video("c") },
    playlists: [{ id: "p1", name: "Mine", videoIds: ["a", "b", "c"] }],
    activePlaylistId: "p1",
    watchCounts: { a: 2 },
    playMode: "sequential",
    currentVideoId: "a",
    unplayableIds: [],
    autoplayNext: true,
    starterVersion: 1,
    videoTags: {},
    dataRev: 4,
  };
}

// hasUnsavedChanges: reference comparison, starter data is never uploaded.
{
  const synced = library();
  assert.equal(hasUnsavedChanges(synced, synced), false, "same reference is saved");
  assert.equal(hasUnsavedChanges(structuredClone(synced), synced), true, "a new reference counts as a change");
  assert.equal(hasUnsavedChanges(synced, null), true, "nothing known to match the server yet");
  const starter = hydrateState(emptyState());
  assert.equal(hasUnsavedChanges(starter, null), false, "starter-shaped state is not sent");
  console.log("ok hasUnsavedChanges compares references and skips starter data");
}

// shouldRefresh: no overlap, 3 second cooldown measured from the previous start.
{
  assert.equal(shouldRefresh({ inFlight: false, lastStartedAt: null, now: 1000 }), true);
  assert.equal(shouldRefresh({ inFlight: true, lastStartedAt: null, now: 1000 }), false);
  assert.equal(shouldRefresh({ inFlight: false, lastStartedAt: 1000, now: 1000 + REFRESH_COOLDOWN_MS - 1 }), false);
  assert.equal(shouldRefresh({ inFlight: false, lastStartedAt: 1000, now: 1000 + REFRESH_COOLDOWN_MS }), true);
  assert.equal(shouldRefresh({ inFlight: true, lastStartedAt: 0, now: 100_000 }), false);
  console.log("ok shouldRefresh skips overlapping refetches and ones within the cooldown");
}

// foldRemote: same content from the server changes nothing and keeps references.
{
  const local = library();
  const result = foldRemote(local, structuredClone(local), local);
  assert.equal(result.next, null);
  assert.equal(result.synced, local);
  console.log("ok foldRemote with identical remote does nothing");
}

// foldRemote: a clean local state adopts the remote result as the synced reference (no save follows).
{
  const local = library();
  const remote: AppState = {
    ...structuredClone(local),
    playlists: [{ id: "p1", name: "Mine", videoIds: ["c", "a", "b"] }],
    watchCounts: { a: 5 },
    currentVideoId: "c",
    dataRev: 5,
  };
  const result = foldRemote(local, remote, local);
  assert.ok(result.next);
  assert.deepEqual(result.next.playlists[0]?.videoIds, ["c", "a", "b"]);
  assert.equal(result.next.watchCounts.a, 5);
  assert.equal(result.next.currentVideoId, "a", "the playing video is not rewound to the server's");
  assert.equal(result.synced, result.next, "remembered as matching the server");
  assert.equal(hasUnsavedChanges(result.next, result.synced), false);
  console.log("ok foldRemote on a clean state adopts the merge without causing a save");
}

// foldRemote: unsaved local edits survive and are still marked unsaved.
{
  const synced = library();
  // A local edit made after the last save: reordered playlist (dataRev bumped) and a play counted.
  const local: AppState = {
    ...synced,
    playlists: [{ id: "p1", name: "Mine", videoIds: ["b", "a", "c"] }],
    watchCounts: { a: 2, b: 1 },
    dataRev: 5,
  };
  const remote: AppState = { ...structuredClone(synced), watchCounts: { a: 3 } };
  const result = foldRemote(local, remote, synced);
  assert.ok(result.next);
  assert.deepEqual(result.next.playlists[0]?.videoIds, ["b", "a", "c"], "local reorder kept");
  assert.deepEqual(result.next.watchCounts, { a: 3, b: 1 }, "counts take the larger value per video");
  assert.equal(result.synced, synced, "the previous synced reference is kept");
  assert.equal(hasUnsavedChanges(result.next, result.synced), true, "local edits still get saved");
  console.log("ok foldRemote keeps unsaved local edits and leaves them pending");
}

// foldRemote: unsaved local edits with nothing new remotely -> no replace, still unsaved.
{
  const synced = library();
  const local: AppState = { ...synced, watchCounts: { a: 9 } };
  const result = foldRemote(local, structuredClone(synced), synced);
  assert.equal(result.next, null);
  assert.equal(result.synced, synced);
  assert.equal(hasUnsavedChanges(local, result.synced), true);
  console.log("ok foldRemote with nothing new keeps local edits pending");
}
