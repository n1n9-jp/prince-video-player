import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MIN_MB_RELEASES, MIN_MB_SONGS, checkCatalogCache } from "./build-catalog.mjs";

const script = fileURLToPath(new URL("./build-catalog.mjs", import.meta.url));
const dirs: string[] = [];

function cacheDir(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "catalog-cache-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  return dir;
}

const rows = (count: number) => JSON.stringify(Array.from({ length: count }, (_, i) => ({ id: `x${i}` })));

try {
  assert.equal(MIN_MB_SONGS, 100);

  const good = await checkCatalogCache(
    cacheDir({ "mb-songs.json": rows(MIN_MB_SONGS), "mb-releases.json": rows(MIN_MB_RELEASES) }),
  );
  assert.equal(good.ok, true);
  assert.equal(good.songs.length, MIN_MB_SONGS);
  assert.equal(good.releases.length, MIN_MB_RELEASES);

  const reject = async (files: Record<string, string>, pattern: RegExp) => {
    const result = await checkCatalogCache(cacheDir(files));
    assert.equal(result.ok, false);
    assert.ok(result.problems.some((line: string) => pattern.test(line)), result.problems.join("\n"));
    return result;
  };
  const okSongs = rows(MIN_MB_SONGS);
  const okReleases = rows(MIN_MB_RELEASES);

  await reject({ "mb-songs.json": "[]", "mb-releases.json": "[]" }, /mb-songs\.json の曲が 0 件/);
  await reject({ "mb-songs.json": rows(MIN_MB_SONGS - 1), "mb-releases.json": okReleases }, /mb-songs\.json/);
  await reject({ "mb-songs.json": okSongs, "mb-releases.json": rows(MIN_MB_RELEASES - 1) }, /mb-releases\.json の/);
  await reject({ "mb-songs.json": okSongs, "mb-releases.json": "{}" }, /配列ではありません/);
  await reject({ "mb-songs.json": "null", "mb-releases.json": okReleases }, /配列ではありません/);
  await reject({ "mb-songs.json": "not json", "mb-releases.json": okReleases }, /JSON として読めません/);
  await reject({ "mb-songs.json": okSongs }, /mb-releases\.json がありません/);
  assert.equal((await reject({}, /mb-songs\.json がありません/)).problems.length, 2);
  console.log("ok catalog cache check accepts enough rows and rejects missing, broken, non-array and short files");

  // 実行時: 不正なキャッシュなら、何も書き出さず日本語のメッセージと終了コード 1 で終わる。
  for (const files of [
    { "mb-songs.json": "[]", "mb-releases.json": "[]" },
    { "mb-songs.json": okSongs, "mb-releases.json": "[]" },
    {},
  ]) {
    const run = spawnSync(process.execPath, [script], {
      env: { ...process.env, CATALOG_CACHE_DIR: cacheDir(files) },
      encoding: "utf8",
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /何も書き込まずに終了します/);
    assert.doesNotMatch(run.stdout, /Wrote/);
  }
  console.log("ok build-catalog exits 1 with a Japanese message and writes nothing for an unusable cache");
} finally {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
}
