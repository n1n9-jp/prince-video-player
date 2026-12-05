import assert from "node:assert/strict";
import {
  nextVideo,
  previousVideo,
  shuffleFrom,
  startVideo,
  type NextVideoInput,
} from "../src/playback/nextVideo.ts";
import type { PlayMode } from "../src/storage/types.ts";

const IDS = ["a", "b", "c", "d", "e"];
const TRIALS = 50;

function input(mode: PlayMode, overrides: Partial<NextVideoInput> = {}): NextVideoInput {
  return { mode, videoIds: IDS, currentVideoId: null, watchCounts: {}, shuffleOrder: [], ...overrides };
}

function sorted(ids: string[]): string[] {
  return [...ids].sort();
}

// sequential
{
  const seq = (current: string | null) => nextVideo(input("sequential", { currentVideoId: current })).videoId;
  assert.equal(seq("a"), "b");
  assert.equal(seq("d"), "e");
  assert.equal(seq("e"), "a");
  assert.equal(seq("zzz"), "a");
  assert.equal(seq(null), "a");
  const prev = (current: string | null) => previousVideo(input("sequential", { currentVideoId: current })).videoId;
  assert.equal(prev("c"), "b");
  assert.equal(prev("a"), "e");
  assert.equal(prev("zzz"), "e");
  assert.equal(prev(null), "e");
  const empty = input("sequential", { videoIds: [], currentVideoId: "a" });
  assert.deepEqual(nextVideo(empty), { videoId: null, shuffleOrder: [] });
  assert.deepEqual(previousVideo(empty), { videoId: null, shuffleOrder: [] });
  assert.deepEqual(startVideo(empty), { videoId: null, shuffleOrder: [] });
  // shuffleOrder is passed through untouched
  const kept = ["x", "y"];
  assert.equal(nextVideo(input("sequential", { currentVideoId: "a", shuffleOrder: kept })).shuffleOrder, kept);
  console.log("ok sequential next/previous, unknown and null current, empty list");
}

// leastPlayed
{
  const counts = { a: 3, b: 1, c: 2, d: 1, e: 5 };
  for (let i = 0; i < TRIALS; i += 1) {
    const r = nextVideo(input("leastPlayed", { currentVideoId: "c", watchCounts: counts }));
    assert.ok(r.videoId === "b" || r.videoId === "d");
  }
  assert.equal(nextVideo(input("leastPlayed", { watchCounts: { a: 2, b: 2, c: 0, d: 2, e: 2 } })).videoId, "c");
  // missing counts are treated as 0
  assert.equal(nextVideo(input("leastPlayed", { currentVideoId: "a", watchCounts: { a: 1, b: 1, c: 1, d: 1 } })).videoId, "e");
  // ties exclude the current video
  for (let i = 0; i < TRIALS; i += 1) {
    const r = nextVideo(input("leastPlayed", { currentVideoId: "a" }));
    assert.notEqual(r.videoId, "a");
    assert.ok(r.videoId !== null && IDS.includes(r.videoId));
  }
  // a unique minimum wins even when it is the current video
  assert.equal(nextVideo(input("leastPlayed", { currentVideoId: "a", watchCounts: { a: 0, b: 1, c: 1, d: 1, e: 1 } })).videoId, "a");
  // single video
  assert.equal(nextVideo(input("leastPlayed", { videoIds: ["only"], currentVideoId: "only" })).videoId, "only");
  assert.equal(nextVideo(input("leastPlayed", { videoIds: ["only"] })).videoId, "only");
  console.log("ok leastPlayed picks the minimum, avoids current on ties, single video");
}

// shuffle: next / previous
{
  const order = ["c", "a", "e", "b", "d"];
  const at = (current: string | null) => nextVideo(input("shuffle", { currentVideoId: current, shuffleOrder: order }));
  assert.equal(at("c").videoId, "a");
  assert.equal(at("e").videoId, "b");
  assert.equal(at("c").shuffleOrder, order);
  assert.equal(at(null).videoId, "c");
  assert.equal(at("zzz").videoId, "c");

  for (let i = 0; i < TRIALS; i += 1) {
    const r = at("d");
    assert.deepEqual(sorted(r.shuffleOrder), sorted(IDS));
    assert.equal(r.videoId, r.shuffleOrder[0]);
    assert.notEqual(r.videoId, "d");
  }
  const two = nextVideo(input("shuffle", { videoIds: ["x", "y"], currentVideoId: "y", shuffleOrder: ["x", "y"] }));
  assert.equal(two.videoId, "x");
  const one = nextVideo(input("shuffle", { videoIds: ["x"], currentVideoId: "x", shuffleOrder: ["x"] }));
  assert.equal(one.videoId, "x");

  // a changed set of videoIds rebuilds the order
  for (const stale of [[], ["a", "b"], ["a", "b", "c", "d", "zzz"], [...IDS, "f"]]) {
    const r = nextVideo(input("shuffle", { currentVideoId: "a", shuffleOrder: stale }));
    assert.deepEqual(sorted(r.shuffleOrder), sorted(IDS));
    assert.ok(r.videoId !== null && IDS.includes(r.videoId));
  }
  const rebuilt = nextVideo(input("shuffle", { shuffleOrder: [] }));
  assert.deepEqual(sorted(rebuilt.shuffleOrder), sorted(IDS));
  assert.equal(rebuilt.videoId, rebuilt.shuffleOrder[0]);

  const prev = (current: string | null) => previousVideo(input("shuffle", { currentVideoId: current, shuffleOrder: order }));
  assert.equal(prev("e").videoId, "a");
  assert.equal(prev("d").videoId, "b");
  assert.equal(prev("c").videoId, "d"); // first wraps to last
  assert.equal(prev(null).videoId, "d");
  assert.equal(prev("zzz").videoId, "d");
  assert.equal(prev("e").shuffleOrder, order);
  const prevStale = previousVideo(input("shuffle", { currentVideoId: "a", shuffleOrder: ["a"] }));
  assert.deepEqual(sorted(prevStale.shuffleOrder), sorted(IDS));
  console.log("ok shuffle next/previous, wrap-around reshuffle, rebuild on changed videoIds");
}

// startVideo
{
  for (const mode of ["sequential", "leastPlayed"] as const) {
    const kept = ["q"];
    const r = startVideo(input(mode, { currentVideoId: "c", shuffleOrder: kept }));
    assert.equal(r.videoId, "c");
    assert.equal(r.shuffleOrder, kept);
  }
  assert.equal(startVideo(input("sequential")).videoId, "a");
  assert.equal(startVideo(input("sequential", { currentVideoId: "zzz" })).videoId, "a");
  assert.equal(startVideo(input("leastPlayed", { watchCounts: { a: 1, b: 1, c: 0, d: 1, e: 1 } })).videoId, "c");
  for (let i = 0; i < TRIALS; i += 1) {
    const r = startVideo(input("shuffle"));
    assert.deepEqual(sorted(r.shuffleOrder), sorted(IDS));
    assert.equal(r.videoId, r.shuffleOrder[0]);
  }
  const unknown = startVideo(input("shuffle", { currentVideoId: "zzz", shuffleOrder: ["c", "a", "e", "b", "d"] }));
  assert.equal(unknown.videoId, "c");
  assert.deepEqual(unknown.shuffleOrder, ["c", "a", "e", "b", "d"]);
  console.log("ok startVideo in each mode");
}

// startVideo (shuffle) walks every video exactly once
{
  const walk = (start: NextVideoInput) => {
    const first = startVideo(start);
    assert.equal(first.videoId, start.currentVideoId);
    assert.equal(first.shuffleOrder[0], start.currentVideoId);
    assert.deepEqual(sorted(first.shuffleOrder), sorted(start.videoIds));
    const seen = [first.videoId as string];
    let cur = first.videoId;
    let order = first.shuffleOrder;
    for (let i = 0; i < start.videoIds.length - 1; i += 1) {
      const r = nextVideo({ ...start, currentVideoId: cur, shuffleOrder: order });
      assert.ok(r.videoId !== null);
      seen.push(r.videoId);
      cur = r.videoId;
      order = r.shuffleOrder;
    }
    assert.deepEqual(sorted(seen), sorted(start.videoIds));
    return first.shuffleOrder;
  };

  for (const current of IDS) {
    for (let i = 0; i < TRIALS; i += 1) {
      const given = shuffleFrom(IDS, null);
      const moved = walk(input("shuffle", { currentVideoId: current, shuffleOrder: given }));
      // relative order of the others is kept
      assert.deepEqual(moved.slice(1), given.filter((id) => id !== current));
      // an empty or stale order still gives a full pass
      walk(input("shuffle", { currentVideoId: current, shuffleOrder: [] }));
      walk(input("shuffle", { currentVideoId: current, shuffleOrder: ["a", "zzz"] }));
    }
  }
  for (const n of [2, 3, 10]) {
    const ids = Array.from({ length: n }, (_, i) => `v${i}`);
    for (const current of ids) {
      walk(input("shuffle", { videoIds: ids, currentVideoId: current, shuffleOrder: shuffleFrom(ids, null) }));
    }
  }
  const single = startVideo(input("shuffle", { videoIds: ["x"], currentVideoId: "x" }));
  assert.deepEqual(single, { videoId: "x", shuffleOrder: ["x"] });
  console.log("ok shuffle start places current first and visits every video once");
}

// shuffleFrom
{
  for (let i = 0; i < TRIALS; i += 1) {
    assert.deepEqual(sorted(shuffleFrom(IDS, null)), sorted(IDS));
    for (const first of IDS) {
      const f = shuffleFrom(IDS, first);
      assert.equal(f[0], first);
      assert.deepEqual(sorted(f), sorted(IDS));
    }
    assert.deepEqual(sorted(shuffleFrom(IDS, "zzz")), sorted(IDS));
  }
  const original = [...IDS];
  shuffleFrom(original, "c");
  assert.deepEqual(original, IDS); // input is not mutated
  assert.deepEqual(shuffleFrom([], "a"), []);
  assert.deepEqual(shuffleFrom(["a"], "a"), ["a"]);
  console.log("ok shuffleFrom keeps the set and puts first at the front");
}
