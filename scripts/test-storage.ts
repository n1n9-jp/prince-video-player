import assert from "node:assert/strict";
import { STARTER_VIDEOS } from "../src/storage/seed.ts";
import { hydrateState } from "../src/storage/hydrate.ts";
import { isDangerousReplace, isStarterShaped, parseState } from "../src/storage/parse.ts";
import { isRetryableStatus, pullLibrary, pushLibrary } from "../src/storage/remoteStore.ts";
import type { AppState, Video } from "../src/storage/types.ts";

function video(id: string, title = id): Video {
  return { id, title, channelTitle: "ch", thumbnailUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
}

function sample(n: number): AppState {
  const videos: Record<string, Video> = {};
  const videoIds: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const id = `vid${i}`;
    videos[id] = video(id, `Song ${i}`);
    videoIds.push(id);
  }
  return {
    videos,
    playlists: [{ id: "p1", name: "Mine", videoIds }],
    activePlaylistId: "p1",
    watchCounts: { vid0: 4 },
    playMode: "shuffle",
    currentVideoId: "vid0",
    unplayableIds: [],
    autoplayNext: true,
    videoTags: {},
    dataRev: 0,
  };
}

const skipped = parseState({
  videos: {
    good: video("good", "Purple Rain"),
    bad: { id: "bad", title: 1 },
  },
  playlists: [
    { id: "p1", name: "A", videoIds: ["good", 3, "good"] },
    { id: "nope" },
  ],
  watchCounts: { good: "2", bad: -1, other: Number.NaN },
  playMode: "nope",
  currentVideoId: 12,
});
assert.ok(skipped);
assert.equal(Object.keys(skipped.videos).join(","), "good");
assert.equal(skipped.playlists.length, 1);
assert.deepEqual(skipped.playlists[0]?.videoIds, ["good"]);
assert.equal(skipped.watchCounts.good, 2);
assert.equal(skipped.playMode, "sequential");
assert.equal(skipped.currentVideoId, null);
console.log("ok parse skips bad records instead of discarding the library");

const fromArray = parseState({
  videos: [video("a"), { title: "no-id" }, video("b")],
  playlists: [{ id: "p", name: "L", videoIds: ["a", "b"] }],
});
assert.ok(fromArray);
assert.deepEqual(Object.keys(fromArray.videos).sort(), ["a", "b"]);
console.log("ok parse accepts a videos array");

const mismatched = parseState({
  videos: { "wrong-key": video("real-id", "Kiss") },
  playlists: [{ id: "p", name: "L", videoIds: ["real-id"] }],
  watchCounts: {},
  playMode: "leastPlayed",
});
assert.ok(mismatched);
assert.ok(mismatched.videos["real-id"]);
assert.equal(mismatched.playMode, "leastPlayed");
console.log("ok parse keeps a video whose object key does not match id");

// Data saved by older builds may still carry the removed starterVersion key.
const legacy = parseState({ videos: {}, playlists: [], starterVersion: 7 });
assert.ok(legacy);
assert.ok(!("starterVersion" in legacy));
console.log("ok parse ignores the retired starterVersion key in saved data");

const rich = sample(12);
const emptyParsed = parseState({ videos: {}, playlists: [] });
assert.ok(emptyParsed);
const empty = hydrateState(emptyParsed);
assert.equal(Object.keys(empty.videos).length, 0);
assert.ok(isStarterShaped(empty));
assert.ok(!isStarterShaped(rich));
assert.ok(isStarterShaped({ ...empty, videos: Object.fromEntries(STARTER_VIDEOS.map((v) => [v.id, v])) }));
assert.ok(!isStarterShaped({ ...empty, videos: { ...Object.fromEntries(STARTER_VIDEOS.map((v) => [v.id, v])), extra: video("extra") } }));
console.log("ok starter-shaped means empty or only starter videos");

assert.ok(isDangerousReplace(rich, empty));
assert.ok(isDangerousReplace(sample(20), sample(5)));
assert.equal(isDangerousReplace(sample(3), sample(2)), false);
assert.equal(isDangerousReplace(empty, rich), false);
console.log("ok dangerous replace rejects shrinking a real library");

const blocked = hydrateState({
  ...sample(4),
  unplayableIds: ["vid1", "vid3"],
  currentVideoId: "vid1",
});
assert.deepEqual(blocked.playlists[0]?.videoIds, ["vid0", "vid2"]);
assert.equal(blocked.currentVideoId, null);
assert.ok(blocked.videos.vid1, "the video record itself stays in the library");
assert.deepEqual(blocked.unplayableIds, ["vid1", "vid3"]);
const playable = hydrateState({ ...sample(4), unplayableIds: ["vid3"], currentVideoId: "vid0" });
assert.equal(playable.currentVideoId, "vid0");
assert.deepEqual(playable.playlists[0]?.videoIds, ["vid0", "vid1", "vid2"]);
console.log("ok hydrate removes unplayable videos from playlists and clears a blocked current video");

const noPlaylists = hydrateState({ ...sample(2), playlists: [], activePlaylistId: null });
assert.equal(noPlaylists.playlists.length, 1);
assert.equal(noPlaylists.activePlaylistId, noPlaylists.playlists[0]?.id);
const staleActive = hydrateState({ ...sample(2), activePlaylistId: "gone" });
assert.equal(staleActive.activePlaylistId, "p1");
const validActive = hydrateState({
  ...sample(2),
  playlists: [
    { id: "p1", name: "A", videoIds: [] },
    { id: "p2", name: "B", videoIds: [] },
  ],
  activePlaylistId: "p2",
});
assert.equal(validActive.activePlaylistId, "p2");
console.log("ok hydrate guarantees a playlist and a valid active playlist");

const creep = STARTER_VIDEOS.find((item) => item.id === "NFXZNt4oLkE");
assert.ok(creep);
const manual = { songIds: ["manual-song"], releaseIds: [], source: "manual" as const, confidence: "high" as const };
const tagged = hydrateState({
  ...sample(2),
  videos: { ...sample(2).videos, [creep.id]: creep },
  videoTags: {
    vid0: manual,
    vid1: { songIds: ["stale"], releaseIds: [], source: "auto", confidence: "low" },
  },
});
assert.deepEqual(tagged.videoTags.vid0, manual, "manual tags survive");
assert.equal(tagged.videoTags.vid1, undefined, "stale auto tags are recomputed away");
assert.ok(tagged.videoTags[creep.id]?.songIds.length, "a matching title gets auto tags");
console.log("ok hydrate keeps manual tags and recomputes auto tags");

type FetchCall = { url: string; init?: RequestInit };
function mockFetch(respond: (call: FetchCall) => Response | Promise<Response>): FetchCall[] {
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return calls;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const pullCalls = mockFetch(() => json(rich));
const pulled = await pullLibrary();
assert.equal(pulled.kind, "ok");
if (pulled.kind === "ok") assert.equal(Object.keys(pulled.state.videos).length, 12);
assert.equal(pullCalls.length, 1);
assert.equal(pullCalls[0]?.init?.method, undefined, "pull is a GET");
mockFetch(() => json({ error: "empty" }, 404));
assert.deepEqual(await pullLibrary(), { kind: "empty" });
console.log("ok pullLibrary returns the server library, or empty on 404");

mockFetch(() => json({ error: "nope" }, 500));
assert.deepEqual(await pullLibrary(), { kind: "error", reason: "load failed (500)" });
mockFetch(() => json({ error: "forbidden" }, 403));
assert.equal((await pullLibrary()).kind, "error");
mockFetch(() => {
  throw new Error("offline");
});
assert.deepEqual(await pullLibrary(), { kind: "error", reason: "network" });
mockFetch(() => new Response("<html>not json</html>", { status: 200 }));
assert.deepEqual(await pullLibrary(), { kind: "error", reason: "unreadable body" });
mockFetch(() => json({ nothing: true }));
assert.equal((await pullLibrary()).kind, "error");
mockFetch(() => json("just a string"));
assert.deepEqual(await pullLibrary(), { kind: "error", reason: "unreadable body" });
console.log("ok pullLibrary reports network errors, non-404 failures, and unreadable bodies as errors");

const starterCalls = mockFetch(() => json({}));
assert.deepEqual(await pushLibrary(empty), { ok: true, saved: null });
assert.equal(starterCalls.length, 0, "starter-shaped state is not uploaded");

mockFetch(() => json({ kept: rich, error: "refusing to replace" }, 409));
const refusedReal = await pushLibrary(sample(3));
assert.ok(!refusedReal.ok);
if (!refusedReal.ok) {
  assert.equal(refusedReal.reason, "refusing to replace");
  assert.equal(Object.keys(refusedReal.kept?.videos ?? {}).length, 12);
}
const okCalls = mockFetch(() => json({ ok: true }));
assert.deepEqual(await pushLibrary(rich, { force: true }), { ok: true, saved: null }, "a body that is not a library");
assert.ok(okCalls[0]?.url.endsWith("?force=1"));
assert.equal(okCalls[0]?.init?.method, "PUT");
mockFetch(() => new Response("", { status: 200 }));
assert.deepEqual(await pushLibrary(rich), { ok: true, saved: null }, "an empty body");
mockFetch(() => new Response("boom", { status: 500 }));
const failed = await pushLibrary(rich);
assert.deepEqual(failed, { ok: false, kept: null, reason: "save failed (500)", retryable: true, status: 500 });
mockFetch(() => {
  throw new Error("offline");
});
assert.deepEqual(await pushLibrary(rich), { ok: false, kept: null, reason: "network", retryable: true, status: null });
console.log("ok pushLibrary skips starter data and reports the server's kept library on refusal");

// 200 with a body: the stored library is returned, including a catalog the server kept.
{
  const sent = { ...sample(3), dataRev: 2 };
  const stored = { ...sample(5), watchCounts: sent.watchCounts, dataRev: 7 };
  const calls = mockFetch((call) => {
    assert.equal(call.init?.method, "PUT");
    assert.deepEqual(JSON.parse(String(call.init?.body)), sent, "the full state is sent");
    return json(stored);
  });
  const result = await pushLibrary(sent);
  assert.equal(calls.length, 1);
  assert.ok(result.ok);
  if (result.ok) {
    assert.ok(result.saved);
    assert.equal(result.saved.dataRev, 7);
    assert.equal(Object.keys(result.saved.videos).length, 5);
  }
  mockFetch(() => json(sent));
  const echoed = await pushLibrary(sent);
  assert.ok(echoed.ok && echoed.saved?.dataRev === 2);
  // 5xx with a JSON error body is a failure without a kept library.
  mockFetch(() => json({ error: "kv down" }, 503));
  assert.deepEqual(await pushLibrary(sent), { ok: false, kept: null, reason: "kv down", retryable: true, status: 503 });
  console.log("ok pushLibrary returns the library the server stored on 200");
}

// Which failures are worth sending again: network, 408, 429 and 5xx; other 4xx never.
{
  for (const status of [408, 429, 500, 502, 503, 504]) assert.equal(isRetryableStatus(status), true, String(status));
  for (const status of [400, 401, 403, 404, 405, 409, 413, 415, 422]) assert.equal(isRetryableStatus(status), false, String(status));

  const sent = sample(3);
  for (const status of [408, 429, 500, 503]) {
    mockFetch(() => json({ error: "later" }, status));
    const r = await pushLibrary(sent);
    assert.ok(!r.ok);
    if (!r.ok) assert.equal(r.retryable, true, `${status} is retried`);
  }
  mockFetch(() => json({ error: "payload too large" }, 413));
  assert.deepEqual(await pushLibrary(sent), { ok: false, kept: null, reason: "payload too large", retryable: false, status: 413 });
  mockFetch(() => json({ error: "unreadable body" }, 400));
  assert.deepEqual(await pushLibrary(sent), { ok: false, kept: null, reason: "unreadable body", retryable: false, status: 400 });
  mockFetch(() => new Response("nope", { status: 403 }));
  assert.deepEqual(await pushLibrary(sent), { ok: false, kept: null, reason: "save failed (403)", retryable: false, status: 403 });
  // A 409 that carries the server's library is a refusal handled by the caller, not a retry.
  mockFetch(() => json({ kept: rich, error: "refusing to replace" }, 409));
  const refused = await pushLibrary(sent);
  assert.ok(!refused.ok);
  if (!refused.ok) {
    assert.ok(refused.kept);
    assert.equal(refused.retryable, false);
    assert.equal(refused.status, 409);
  }
  console.log("ok pushLibrary marks only network, 408, 429 and 5xx failures as retryable");
}
