import { foldTitle } from "../catalog/normalize";
import type { Concert, Song, VideoTagging } from "../catalog/types";
import type { Video } from "../storage/types";

export type KindFilter = "all" | "official" | "live" | "unreleased" | "cover";

/** The part of the catalog index that search needs. `catalogIndex` satisfies it. */
export type CatalogLookup = {
  songsById: ReadonlyMap<string, Song>;
  concertsById: ReadonlyMap<string, Concert>;
};

export type SearchEntry = {
  video: Video;
  tagging: VideoTagging | undefined;
  hay: string;
  folded: string;
};

export type SearchOptions = {
  query: string;
  kind: KindFilter;
  showListed: boolean;
  showUnplayable: boolean;
  playlistIds: ReadonlySet<string>;
  blockedIds: ReadonlySet<string>;
};

export function buildSearchIndex(
  videos: readonly Video[],
  videoTags: Readonly<Record<string, VideoTagging>>,
  lookup: CatalogLookup,
): SearchEntry[] {
  return videos.map((video) => {
    const tagging = videoTags[video.id];
    const concert = tagging?.concertId ? lookup.concertsById.get(tagging.concertId) : undefined;
    const songTitles = (tagging?.songIds ?? []).map((id) => lookup.songsById.get(id)?.title ?? "");
    const fields = [video.title, video.channelTitle, video.id, ...songTitles, ...(concert?.aliases ?? [])].join(" ");
    return { video, tagging, hay: fields.toLowerCase(), folded: foldTitle(fields) };
  });
}

export function matchesKind(tagging: VideoTagging | undefined, kind: KindFilter, lookup: CatalogLookup): boolean {
  if (kind === "all") return true;
  if (!tagging) return false;
  if (kind === "live") return Boolean(tagging.concertId);
  return tagging.songIds.some((id) => {
    const song = lookup.songsById.get(id);
    if (!song) return false;
    if (kind === "unreleased") return song.kind === "unreleased";
    if (kind === "cover") return song.kind === "cover";
    return song.kind === "official" || song.kind === "laterReleased";
  });
}

export function matchesQuery(hay: string, folded: string, raw: string): boolean {
  const tokens = raw.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.every((token) => {
    if (hay.includes(token)) return true;
    const foldedToken = foldTitle(token);
    return foldedToken.length > 0 && folded.includes(foldedToken);
  });
}

export function searchVideos(index: readonly SearchEntry[], options: SearchOptions, lookup: CatalogLookup): Video[] {
  const { query, kind, showListed, showUnplayable, playlistIds, blockedIds } = options;
  const result: Video[] = [];
  for (const { video, tagging, hay, folded } of index) {
    if (!showListed && playlistIds.has(video.id)) continue;
    if (!showUnplayable && blockedIds.has(video.id)) continue;
    if (matchesKind(tagging, kind, lookup) && matchesQuery(hay, folded, query)) result.push(video);
  }
  return result;
}
