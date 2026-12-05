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

// shuffle: walking one lap from a given state visits every video exactly once
function lap(start: NextVideoInput, step: typeof nextVideo = nextVideo): string[] {
  const seen = [start.currentVideoId as string];
  let cur = start.currentVideoId;
  let order = start.shuffleOrder;
  for (let i = 0; i < start.videoIds.length - 1; i += 1) {
    const r = step({ ...start, currentVideoId: cur, shuffleOrder: order });
    assert.ok(r.videoId !== null);
    seen.push(r.videoId);
    cur = r.videoId;
    order = r.shuffleOrder;
  }
  return seen;
}

function assertOnePass(seen: string[], ids: string[]) {
  assert.equal(new Set(seen).size, seen.length, `duplicate in ${seen.join(",")}`);
  assert.deepEqual(sorted(seen), sorted(ids));
}

// (a) switching to shuffle: the order starts at the current video
{
  for (const current of IDS) {
    for (let i = 0; i < TRIALS; i += 1) {
      const order = shuffleFrom(IDS, current);
      assert.equal(order[0], current);
      assertOnePass(lap(input("shuffle", { currentVideoId: current, shuffleOrder: order })), IDS);
    }
  }
  console.log("ok shuffle from the current video visits every video once");
}

// (b) the queue changed: the rebuilt order starts at the current video
{
  const changes: Array<{ name: string; ids: string[]; current: string; stale: string[] }> = [
    { name: "added", ids: [...IDS, "f"], current: "c", stale: ["e", "a", "c", "b", "d"] },
    { name: "removed", ids: ["a", "b", "c", "e"], current: "e", stale: ["e", "a", "c", "b", "d"] },
    { name: "year switch", ids: ["p", "q", "c", "r"], current: "c", stale: IDS },
    { name: "empty order", ids: IDS, current: "b", stale: [] },
  ];
  for (const { name, ids, current, stale } of changes) {
    for (let i = 0; i < TRIALS; i += 1) {
      const base = input("shuffle", { videoIds: ids, currentVideoId: current, shuffleOrder: stale });
      const next = nextVideo(base);
      assert.equal(next.shuffleOrder[0], current, name);
      assert.equal(next.videoId, next.shuffleOrder[1], name);
      assert.deepEqual(sorted(next.shuffleOrder), sorted(ids), name);
      assertOnePass(lap(base), ids);

      const prev = previousVideo(base);
      assert.equal(prev.shuffleOrder[0], current, name);
      assert.equal(prev.videoId, prev.shuffleOrder[prev.shuffleOrder.length - 1], name);
      assertOnePass(lap(base, previousVideo), ids);
    }
  }
  // the current video left the queue: a fresh order of the new queue, from its head
  for (let i = 0; i < TRIALS; i += 1) {
    const ids = ["a", "b", "d", "e"];
    const r = nextVideo(input("shuffle", { videoIds: ids, currentVideoId: "c", shuffleOrder: IDS }));
    assert.deepEqual(sorted(r.shuffleOrder), sorted(ids));
    assert.equal(r.videoId, r.shuffleOrder[0]);
    assertOnePass(lap(input("shuffle", { videoIds: ids, currentVideoId: r.videoId, shuffleOrder: r.shuffleOrder })), ids);
  }
  // a single-video queue stays on that video
  assert.equal(nextVideo(input("shuffle", { videoIds: ["x"], currentVideoId: "x", shuffleOrder: ["y"] })).videoId, "x");
  assert.equal(previousVideo(input("shuffle", { videoIds: ["x"], currentVideoId: "x", shuffleOrder: [] })).videoId, "x");
  console.log("ok shuffle rebuilt after a queue change starts at the current video and visits every video once");
}

// (c) previous at the head wraps to the tail; the following lap is a fresh full pass
{
  for (let i = 0; i < TRIALS; i += 1) {
    const order = shuffleFrom(IDS, null);
    const head = order[0] as string;
    const tail = order[order.length - 1] as string;
    const back = previousVideo(input("shuffle", { currentVideoId: head, shuffleOrder: order }));
    assert.equal(back.videoId, tail);
    assert.equal(back.shuffleOrder, order);
    const seen: string[] = [];
    let cur: string | null = tail;
    let ord = back.shuffleOrder;
    for (let k = 0; k < IDS.length; k += 1) {
      const n = nextVideo(input("shuffle", { currentVideoId: cur, shuffleOrder: ord }));
      assert.ok(n.videoId !== null);
      seen.push(n.videoId);
      cur = n.videoId;
      ord = n.shuffleOrder;
    }
    assertOnePass(seen, IDS);
    assert.notEqual(seen[0], tail);
  }
  console.log("ok shuffle previous at the head wraps to the tail and the next lap is a full pass");
}
