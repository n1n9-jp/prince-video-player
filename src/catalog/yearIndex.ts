import { catalogIndex } from "./index";
import type { Song, VideoTagging } from "./types";
import type { Playlist, Video } from "../storage/types";

export type YearBar = {
  year: number;
  count: number;
};

export type PlayableSong = {
  song: Song;
  year: number;
  videoIds: string[];
};

export type YearIndex = {
  bars: YearBar[];
  songsByYear: Map<number, PlayableSong[]>;
};

export function songYear(song: Song): number | undefined {
  if (song.year != null) return song.year;
  if (!song.firstReleaseId) return undefined;
  const release = catalogIndex.releasesById.get(song.firstReleaseId);
  const y = release?.date ? Number(release.date.slice(0, 4)) : Number.NaN;
  return Number.isFinite(y) ? y : undefined;
}

export function buildYearIndex(videos: Record<string, Video>, videoTags: Record<string, VideoTagging>): YearIndex {
  const videoIdsBySong = new Map<string, string[]>();
  for (const [videoId, tagging] of Object.entries(videoTags)) {
    if (!videos[videoId]) continue;
    for (const songId of tagging.songIds) {
      const list = videoIdsBySong.get(songId);
      if (list) list.push(videoId);
      else videoIdsBySong.set(songId, [videoId]);
    }
  }

  const songsByYear = new Map<number, PlayableSong[]>();
  for (const [songId, videoIds] of videoIdsBySong) {
    const song = catalogIndex.songsById.get(songId);
    if (!song) continue;
    const year = songYear(song);
    if (year == null) continue;
    const entry: PlayableSong = { song, year, videoIds };
    const list = songsByYear.get(year);
    if (list) list.push(entry);
    else songsByYear.set(year, [entry]);
  }

  for (const list of songsByYear.values()) {
    list.sort((a, b) => a.song.title.localeCompare(b.song.title, "ja"));
  }

  const bars = [...songsByYear.entries()]
    .map(([year, songs]) => ({ year, count: songs.length }))
    .sort((a, b) => a.year - b.year);

  return { bars, songsByYear };
}

export function pickRandomSelection(index: YearIndex): { year: number; songId: string } | null {
  if (index.bars.length === 0) return null;
  const bar = index.bars[Math.floor(Math.random() * index.bars.length)];
  if (!bar) return null;
  const songs = index.songsByYear.get(bar.year) ?? [];
  if (songs.length === 0) return null;
  const entry = songs[Math.floor(Math.random() * songs.length)];
  if (!entry) return null;
  return { year: bar.year, songId: entry.song.id };
}

export function videosForYear(index: YearIndex, year: number): string[] {
  const songs = index.songsByYear.get(year) ?? [];
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const entry of songs) {
    for (const id of entry.videoIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

export function yearPlaylistId(year: number): string {
  return `year-${year}`;
}

export function parseYearPlaylistId(id: string): number | null {
  const match = /^year-(\d+)$/.exec(id);
  if (!match) return null;
  const year = Number(match[1]);
  return Number.isFinite(year) ? year : null;
}

export function yearPlaylists(
  index: YearIndex,
  videos: Record<string, Video>,
  unplayableIds: string[],
): Playlist[] {
  const blocked = new Set(unplayableIds);
  const lists: Playlist[] = [];
  for (let i = index.bars.length - 1; i >= 0; i--) {
    const bar = index.bars[i];
    if (!bar) continue;
    const videoIds = videosForYear(index, bar.year).filter((id) => videos[id] && !blocked.has(id));
    if (videoIds.length === 0) continue;
    lists.push({ id: yearPlaylistId(bar.year), name: `${bar.year}年`, videoIds });
  }
  return lists;
}
