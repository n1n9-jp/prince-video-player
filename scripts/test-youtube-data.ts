import assert from "node:assert/strict";
import { QUOTA_EXCEEDED_MESSAGE, isQuotaExceeded, youtubeErrorMessage } from "../src/youtube/apiError.ts";
import { searchVideos } from "../src/youtube/dataApi.ts";
import { parseChannelRef, parseVideoId } from "../src/youtube/parse.ts";
import {
  MAX_CACHED_QUERIES,
  SEARCH_CACHE_KEY,
  getCachedSearch,
  putCachedSearch,
} from "../src/youtube/searchCache.ts";
import type { Video } from "../src/storage/types.ts";

function video(id: string): Video {
  return { id, title: id, channelTitle: "ch", thumbnailUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
}

// parseVideoId
const ID = "dQw4w9WgXcQ";
assert.equal(parseVideoId(ID), ID);
assert.equal(parseVideoId(`  ${ID}  `), ID);
assert.equal(parseVideoId(`https://www.youtube.com/watch?v=${ID}`), ID);
assert.equal(parseVideoId(`https://www.youtube.com/watch?v=${ID}&list=PLx`), ID);
assert.equal(parseVideoId(`https://youtu.be/${ID}`), ID);
assert.equal(parseVideoId(`https://youtu.be/${ID}?t=30`), ID);
assert.equal(parseVideoId(`https://www.youtube.com/embed/${ID}`), ID);
assert.equal(parseVideoId(`https://www.youtube.com/shorts/${ID}`), ID);
assert.equal(parseVideoId(`https://www.youtube.com/live/${ID}`), ID);
assert.equal(parseVideoId(""), null);
assert.equal(parseVideoId("not a url"), null);
assert.equal(parseVideoId("short"), null);
assert.equal(parseVideoId("dQw4w9WgXcQx"), null);
assert.equal(parseVideoId("https://example.com/watch?v=dQw4w9WgXcQ"), null);
assert.equal(parseVideoId("https://www.youtube.com/watch?v=short"), null);
assert.equal(parseVideoId("https://www.youtube.com/playlist?list=PLx"), null);
console.log("ok parseVideoId accepts ids and the supported URL shapes only");

// parseChannelRef
const CHANNEL = "UCuAXFkgsw1L7xaCfnd5JJOw";
assert.deepEqual(parseChannelRef("@prince"), { type: "handle", value: "@prince" });
assert.deepEqual(parseChannelRef("https://www.youtube.com/@prince"), { type: "handle", value: "@prince" });
assert.deepEqual(parseChannelRef(`https://www.youtube.com/channel/${CHANNEL}`), { type: "id", value: CHANNEL });
assert.deepEqual(parseChannelRef(CHANNEL), { type: "id", value: CHANNEL });
assert.deepEqual(parseChannelRef("https://www.youtube.com/user/someone"), { type: "username", value: "someone" });
assert.deepEqual(parseChannelRef("https://www.youtube.com/c/prince"), { type: "handle", value: "@prince" });
assert.equal(parseChannelRef(""), null);
assert.equal(parseChannelRef("@"), null);
assert.equal(parseChannelRef("prince"), null);
assert.equal(parseChannelRef("https://example.com/@prince"), null);
assert.equal(parseChannelRef("https://www.youtube.com/channel/UCshort"), null);
console.log("ok parseChannelRef handles @handle, channel URLs and channel ids");

// 割り当て超過の判定
const quotaBody = { error: { code: 403, message: "quota", errors: [{ reason: "quotaExceeded", domain: "youtube.quota" }] } };
const dailyBody = { error: { code: 403, message: "daily", errors: [{ reason: "dailyLimitExceeded" }] } };
assert.equal(isQuotaExceeded(403, quotaBody), true);
assert.equal(isQuotaExceeded(403, dailyBody), true);
assert.equal(isQuotaExceeded(403, { error: { errors: [{ reason: "forbidden" }, { reason: "quotaExceeded" }] } }), true);
assert.equal(isQuotaExceeded(400, quotaBody), false);
assert.equal(isQuotaExceeded(403, { error: { errors: [{ reason: "forbidden" }] } }), false);
assert.equal(isQuotaExceeded(403, { error: { message: "quotaExceeded" } }), false);
assert.equal(isQuotaExceeded(403, { error: "quotaExceeded" }), false);
assert.equal(isQuotaExceeded(403, {}), false);
assert.equal(isQuotaExceeded(403, null), false);
assert.equal(youtubeErrorMessage(quotaBody, 403, "失敗"), QUOTA_EXCEEDED_MESSAGE);
assert.ok(QUOTA_EXCEEDED_MESSAGE.includes("太平洋時間の午前0時"));
assert.equal(youtubeErrorMessage({ error: { message: "bad" } }, 400, "失敗"), "bad");
assert.equal(youtubeErrorMessage({ error: "worker says" }, 503, "失敗"), "worker says");
assert.equal(youtubeErrorMessage({}, 500, "失敗"), "失敗（500）");
console.log("ok quota errors are detected and mapped to the quota message");

// 検索キャッシュ
type Stub = { data: Map<string, string>; failWrites: number; writes: number };

function installStorage(options: { failWrites?: number; maxChars?: number } = {}): Stub {
  const stub: Stub = { data: new Map(), failWrites: options.failWrites ?? 0, writes: 0 };
  const storage = {
    getItem: (key: string) => stub.data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      stub.writes += 1;
      if (stub.failWrites > 0) {
        stub.failWrites -= 1;
        throw new Error("QuotaExceededError");
      }
      if (options.maxChars !== undefined && value.length > options.maxChars) throw new Error("QuotaExceededError");
      stub.data.set(key, value);
    },
    removeItem: (key: string) => void stub.data.delete(key),
  };
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });
  return stub;
}

function storedKeys(stub: Stub): string[] {
  const parsed = JSON.parse(stub.data.get(SEARCH_CACHE_KEY) ?? "{}") as { entries?: { key: string }[] };
  return (parsed.entries ?? []).map((entry) => entry.key);
}

{
  const stub = installStorage();
  assert.equal(getCachedSearch("a"), undefined);
  putCachedSearch("a", [video("v1")]);
  assert.deepEqual(getCachedSearch("a")?.map((v) => v.id), ["v1"]);
  for (let i = 0; i < MAX_CACHED_QUERIES + 5; i += 1) putCachedSearch(`q${i}`, [video(`v${i}`)]);
  const keys = storedKeys(stub);
  assert.equal(keys.length, MAX_CACHED_QUERIES);
  assert.equal(keys[keys.length - 1], `q${MAX_CACHED_QUERIES + 4}`);
  assert.equal(getCachedSearch("a"), undefined);
  assert.equal(getCachedSearch("q4"), undefined);
  assert.ok(getCachedSearch("q5"));
  putCachedSearch("q5", [video("again")]);
  assert.equal(storedKeys(stub).length, MAX_CACHED_QUERIES);
  assert.equal(storedKeys(stub).at(-1), "q5");
  assert.equal(getCachedSearch("q5")?.[0]?.id, "again");
}
console.log("ok search cache keeps at most 30 queries and drops the oldest first");

{
  const stub = installStorage();
  stub.data.set(
    SEARCH_CACHE_KEY,
    JSON.stringify({ "purple rain": [video("old1")], "1999": [video("old2")], broken: "x" }),
  );
  assert.equal(getCachedSearch("purple rain")?.[0]?.id, "old1");
  assert.equal(getCachedSearch("1999")?.[0]?.id, "old2");
  assert.equal(getCachedSearch("broken"), undefined);
  putCachedSearch("new", [video("n1")]);
  assert.equal(getCachedSearch("purple rain")?.[0]?.id, "old1");
  assert.equal(getCachedSearch("new")?.[0]?.id, "n1");
  stub.data.set(SEARCH_CACHE_KEY, "not json");
  assert.equal(getCachedSearch("new"), undefined);
  putCachedSearch("after", [video("a1")]);
  assert.equal(getCachedSearch("after")?.[0]?.id, "a1");
}
console.log("ok search cache reads the old record format and recovers from garbage");

{
  const stub = installStorage({ failWrites: 1_000 });
  assert.doesNotThrow(() => putCachedSearch("x", [video("v")]));
  assert.equal(stub.writes, 2);
  assert.equal(getCachedSearch("x"), undefined);
}
console.log("ok failing writes never throw and retry only once");

{
  const stub = installStorage();
  for (let i = 0; i < 20; i += 1) putCachedSearch(`q${i}`, [video(`v${i}`)]);
  stub.failWrites = 1;
  putCachedSearch("fresh", [video("f")]);
  const keys = storedKeys(stub);
  assert.equal(keys.length, 11);
  assert.equal(keys.at(-1), "fresh");
  assert.equal(getCachedSearch("q9"), undefined);
  assert.ok(getCachedSearch("q10"));
}
console.log("ok a quota failure drops the older half and retries");

{
  const stub = installStorage({ maxChars: 600 });
  for (let i = 0; i < 20; i += 1) {
    assert.doesNotThrow(() => putCachedSearch(`q${i}`, [video(`v${i}`)]));
  }
  assert.ok((stub.data.get(SEARCH_CACHE_KEY)?.length ?? 0) <= 600);
}
console.log("ok search cache stays within a small storage limit");

// 検索（fetch をモック）: 割り当て超過と 0 件はキャッシュに残らない
{
  const realFetch = globalThis.fetch;
  type Reply = { status: number; body: unknown };
  let calls: string[] = [];

  function mockFetch(handler: (resource: string, params: URLSearchParams) => Reply): void {
    globalThis.fetch = (async (input: unknown) => {
      const url = new URL(String(input), "http://localhost");
      calls.push(url.pathname.split("/").pop() ?? "");
      const reply = handler(url.pathname.split("/").pop() ?? "", url.searchParams);
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }) as typeof fetch;
  }

  const searchItems = (ids: string[]) => ({
    items: ids.map((id) => ({ id: { videoId: id }, snippet: { title: `song ${id}`, channelTitle: "fan" } })),
  });
  const quotaReply: Reply = { status: 403, body: quotaBody };

  try {
    // videos.list だけが割り当て超過: 検索全体が失敗し、保存しない
    installStorage();
    calls = [];
    mockFetch((resource) => (resource === "search" ? { status: 200, body: searchItems(["aaaaaaaaaaa"]) } : quotaReply));
    await assert.rejects(searchVideos("quota case"), (err: Error) => err.message === QUOTA_EXCEEDED_MESSAGE);
    assert.equal(getCachedSearch("quota case"), undefined);
    assert.ok(calls.includes("videos"));

    // 割り当て超過以外の videos.list の失敗: 未確認のまま結果は返すが、保存しない（次の検索で確認し直す）
    installStorage();
    calls = [];
    mockFetch((resource) =>
      resource === "search" ? { status: 200, body: searchItems(["bbbbbbbbbbb"]) } : { status: 500, body: { error: "boom" } },
    );
    assert.deepEqual((await searchVideos("server error")).map((v) => v.id), ["bbbbbbbbbbb"]);
    assert.equal(getCachedSearch("server error"), undefined);
    const failedCalls = calls.length;
    assert.ok(calls.includes("videos"));
    assert.deepEqual((await searchVideos("server error")).map((v) => v.id), ["bbbbbbbbbbb"]);
    assert.equal(calls.length, failedCalls * 2);

    // 次の検索で確認に成功すれば、確認済みの結果だけが保存される
    installStorage();
    let videosFails = true;
    mockFetch((resource) => {
      if (resource === "search") return { status: 200, body: searchItems(["fffffffffff", "ggggggggggg"]) };
      if (videosFails) return { status: 500, body: { error: "boom" } };
      return {
        status: 200,
        body: { items: [{ id: "fffffffffff", status: { embeddable: true } }, { id: "ggggggggggg", status: { embeddable: false } }] },
      };
    });
    assert.deepEqual((await searchVideos("retry case")).map((v) => v.id), ["fffffffffff", "ggggggggggg"]);
    assert.equal(getCachedSearch("retry case"), undefined);
    videosFails = false;
    assert.deepEqual((await searchVideos("retry case")).map((v) => v.id), ["fffffffffff"]);
    assert.deepEqual(getCachedSearch("retry case")?.map((v) => v.id), ["fffffffffff"]);

    // 403 でも割り当て超過ではない失敗（forbidden）も同様: 結果は返すが保存しない
    installStorage();
    mockFetch((resource) =>
      resource === "search"
        ? { status: 200, body: searchItems(["ccccccccccc"]) }
        : { status: 403, body: { error: { errors: [{ reason: "forbidden" }] } } },
    );
    assert.deepEqual((await searchVideos("forbidden")).map((v) => v.id), ["ccccccccccc"]);
    assert.equal(getCachedSearch("forbidden"), undefined);

    // ネットワーク例外（fetch の reject）も同様
    installStorage();
    globalThis.fetch = (async (input: unknown) => {
      const resource = new URL(String(input), "http://localhost").pathname.split("/").pop();
      if (resource === "search") return new Response(JSON.stringify(searchItems(["hhhhhhhhhhh"])), { status: 200 });
      throw new TypeError("network down");
    }) as typeof fetch;
    assert.deepEqual((await searchVideos("network down")).map((v) => v.id), ["hhhhhhhhhhh"]);
    assert.equal(getCachedSearch("network down"), undefined);

    // 0 件は保存せず、次回また問い合わせる
    installStorage();
    calls = [];
    mockFetch(() => ({ status: 200, body: { items: [] } }));
    assert.deepEqual(await searchVideos("nothing here"), []);
    assert.equal(getCachedSearch("nothing here"), undefined);
    const firstCalls = calls.length;
    assert.ok(firstCalls > 0);
    assert.deepEqual(await searchVideos("nothing here"), []);
    assert.equal(calls.length, firstCalls * 2);

    // 埋め込み不可を除いた結果は保存され、2 回目は通信しない
    installStorage();
    calls = [];
    mockFetch((resource) =>
      resource === "search"
        ? { status: 200, body: searchItems(["ddddddddddd", "eeeeeeeeeee"]) }
        : {
            status: 200,
            body: {
              items: [
                { id: "ddddddddddd", status: { embeddable: true } },
                { id: "eeeeeeeeeee", status: { embeddable: false } },
              ],
            },
          },
    );
    assert.deepEqual((await searchVideos("ok case")).map((v) => v.id), ["ddddddddddd"]);
    assert.deepEqual(getCachedSearch("ok case")?.map((v) => v.id), ["ddddddddddd"]);
    calls = [];
    assert.deepEqual((await searchVideos("ok case")).map((v) => v.id), ["ddddddddddd"]);
    assert.equal(calls.length, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
}
console.log("ok search fails on quota, skips the cache when a check failed, and never caches empty results");

Object.defineProperty(globalThis, "localStorage", { value: undefined, configurable: true, writable: true });
assert.doesNotThrow(() => putCachedSearch("nostorage", [video("v")]));
assert.equal(getCachedSearch("nostorage"), undefined);
console.log("ok search cache tolerates missing localStorage");
