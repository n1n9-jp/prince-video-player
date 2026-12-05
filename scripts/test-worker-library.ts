import assert from "node:assert/strict";
import worker from "../worker/index.ts";
import type { AppState, Video } from "../src/storage/types.ts";

type PutCall = { key: string; value: string };
type FetchArgs = Parameters<typeof worker.fetch>;

function makeKv(initial?: AppState) {
  const store = new Map<string, string>();
  if (initial) store.set("library", JSON.stringify(initial));
  const puts: PutCall[] = [];
  const kv = {
    async get(key: string, type?: string): Promise<unknown> {
      const raw = store.get(key);
      if (raw === undefined) return null;
      return type === "json" ? (JSON.parse(raw) as unknown) : raw;
    },
    async put(key: string, value: string): Promise<void> {
      puts.push({ key, value });
      store.set(key, value);
    },
  };
  return { kv, store, puts };
}

type Kv = ReturnType<typeof makeKv>;

function video(id: string): Video {
  return { id, title: `Song ${id}`, channelTitle: "ch", thumbnailUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
}

function sample(n: number, patch: Partial<AppState> = {}): AppState {
  const videos: Record<string, Video> = {};
  const videoIds: string[] = [];
  for (let i = 0; i < n; i += 1) {
    videos[`vid${i}`] = video(`vid${i}`);
    videoIds.push(`vid${i}`);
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
    starterVersion: 1,
    videoTags: {},
    dataRev: 1,
    ...patch,
  };
}

function send(kv: Kv, path: string, method: string, body?: string, query = ""): Promise<Response> {
  const request = new Request(`https://example.test${path}${query}`, { method, body }) as FetchArgs[0];
  const env = { LIBRARY: kv.kv } as unknown as FetchArgs[1];
  const ctx = {} as FetchArgs[2];
  return worker.fetch(request, env, ctx);
}

const call = (kv: Kv, method: string, body?: string) => send(kv, "/api/library", method, body);
const put = (kv: Kv, state: unknown, query = "") => send(kv, "/api/library", "PUT", JSON.stringify(state), query);

// empty state: GET is 404
{
  const kv = makeKv();
  const res = await call(kv, "GET");
  assert.equal(res.status, 404);
  assert.equal(kv.puts.length, 0);
}

// first PUT writes only "library"; a changed PUT backs up the previous content first
{
  const kv = makeKv();
  const first = sample(10);
  const res = await put(kv, first);
  assert.equal(res.status, 200);
  assert.deepEqual(
    kv.puts.map((p) => p.key),
    ["library"],
  );

  kv.puts.length = 0;
  const second = sample(10, { currentVideoId: "vid3", dataRev: 2 });
  const res2 = await put(kv, second);
  assert.equal(res2.status, 200);
  assert.deepEqual(
    kv.puts.map((p) => p.key),
    ["library:prev", "library"],
  );
  assert.deepEqual(JSON.parse(kv.puts[0]!.value), first);
  assert.deepEqual(JSON.parse(kv.puts[1]!.value), second);

  // same content again: no KV writes, same content returned
  kv.puts.length = 0;
  const res3 = await put(kv, second);
  assert.equal(res3.status, 200);
  assert.equal(kv.puts.length, 0);
  assert.deepEqual(await res3.json(), second);

  // same content with different key order (top level and nested): still no writes
  const reordered = {
    dataRev: 2,
    videoTags: {},
    starterVersion: 1,
    autoplayNext: true,
    unplayableIds: [],
    currentVideoId: "vid3",
    playMode: "shuffle",
    watchCounts: { vid0: 4 },
    activePlaylistId: "p1",
    playlists: second.playlists,
    videos: Object.fromEntries(
      Object.entries(second.videos)
        .reverse()
        .map(([id, v]) => [id, { thumbnailUrl: v.thumbnailUrl, channelTitle: v.channelTitle, title: v.title, id: v.id }]),
    ),
  };
  const res4 = await put(kv, reordered);
  assert.equal(res4.status, 200);
  assert.equal(kv.puts.length, 0);

  // GET returns what is stored
  assert.deepEqual(await (await call(kv, "GET")).json(), second);
}

// stale dataRev keeps stored library data but takes the incoming watchCounts
{
  const stored = sample(10, { dataRev: 5 });
  const kv = makeKv(stored);
  const stale = sample(10, {
    dataRev: 2,
    watchCounts: { vid0: 9, vid1: 1 },
    playlists: [{ id: "p-old", name: "Old", videoIds: ["vid0"] }],
    activePlaylistId: "p-old",
  });
  const res = await put(kv, stale);
  assert.equal(res.status, 200);
  const body = (await res.json()) as AppState;
  assert.deepEqual(body.videos, stored.videos);
  assert.deepEqual(body.playlists, stored.playlists);
  assert.equal(body.activePlaylistId, "p1");
  assert.equal(body.dataRev, 5);
  assert.deepEqual(body.watchCounts, { vid0: 9, vid1: 1 });
  assert.deepEqual(
    kv.puts.map((p) => p.key),
    ["library:prev", "library"],
  );

  // a stale PUT that resolves to what is already stored writes nothing
  kv.puts.length = 0;
  const res2 = await put(kv, sample(10, { dataRev: 1, watchCounts: { vid0: 9, vid1: 1 } }));
  assert.equal(res2.status, 200);
  assert.equal(kv.puts.length, 0);
}

// big shrink: 409 with kept, unless force=1
{
  const stored = sample(10);
  const kv = makeKv(stored);
  const shrunk = sample(2, { dataRev: 2 });
  const res = await put(kv, shrunk);
  assert.equal(res.status, 409);
  const body = (await res.json()) as { error: string; kept: AppState };
  assert.deepEqual(body.kept, stored);
  assert.equal(kv.puts.length, 0);

  const forced = await put(kv, shrunk, "?force=1");
  assert.equal(forced.status, 200);
  assert.deepEqual(
    kv.puts.map((p) => p.key),
    ["library:prev", "library"],
  );
}

// invalid JSON, invalid library, non-PUT methods, unknown path
{
  const kv = makeKv();
  assert.equal((await call(kv, "PUT", "{not json")).status, 400);
  assert.equal((await call(kv, "PUT", JSON.stringify({ foo: 1 }))).status, 400);
  assert.equal((await call(kv, "POST", "{}")).status, 405);
  assert.equal((await call(kv, "DELETE")).status, 405);
  assert.equal((await send(kv, "/nope", "GET")).status, 404);
  assert.equal(kv.puts.length, 0);
}

console.log("ok worker library");
