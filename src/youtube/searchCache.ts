import type { Video } from "../storage/types";

export const SEARCH_CACHE_KEY = "prince-video-player:search:v4";
export const MAX_CACHED_QUERIES = 30;

type CacheEntry = { key: string; videos: Video[] };

// 保存形式は { version: 2, entries: [{ key, videos }, ...] }（古い順）。
// 旧形式の { [クエリ]: Video[] } も読む。
function readEntries(): CacheEntry[] {
  try {
    const raw = localStorage.getItem(SEARCH_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return [];
    const record = parsed as Record<string, unknown>;
    if (record.version === 2 && Array.isArray(record.entries)) {
      return record.entries.filter(
        (entry): entry is CacheEntry =>
          Boolean(entry) && typeof entry.key === "string" && Array.isArray(entry.videos),
      );
    }
    return Object.entries(record)
      .filter((pair): pair is [string, Video[]] => Array.isArray(pair[1]))
      .map(([key, videos]) => ({ key, videos }));
  } catch {
    return [];
  }
}

function writeEntries(entries: CacheEntry[]): boolean {
  try {
    localStorage.setItem(SEARCH_CACHE_KEY, JSON.stringify({ version: 2, entries }));
    return true;
  } catch {
    return false;
  }
}

export function getCachedSearch(key: string): Video[] | undefined {
  return readEntries().find((entry) => entry.key === key)?.videos;
}

// 保存に失敗しても例外は出さない。容量超過のときは古い半分を捨てて 1 回だけ再試行する。
export function putCachedSearch(key: string, videos: Video[]): void {
  const entries = readEntries().filter((entry) => entry.key !== key);
  entries.push({ key, videos });
  const kept = entries.slice(-MAX_CACHED_QUERIES);
  if (writeEntries(kept)) return;
  writeEntries(kept.slice(Math.floor(kept.length / 2)));
}
