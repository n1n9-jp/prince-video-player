import { catalogIndex } from "./index";
import { performanceYear } from "./performanceYear";
import type { Song, VideoTagging } from "./types";
import type { Video } from "../storage/types";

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

/** 曲タグのないライブ・番組出演の動画を、公演年にまとめる枠の ID（カタログの曲ではない）。 */
export const UNTITLED_LIVE_ID = "__untitled-live__";

function untitledLiveSong(): Song {
  return { id: UNTITLED_LIVE_ID, title: "曲名なしのライブ・出演", aliases: [], kind: "official", confidence: "high" };
}

export function songYear(song: Song): number | undefined {
  if (song.year != null) return song.year;
  if (!song.firstReleaseId) return undefined;
  const release = catalogIndex.releasesById.get(song.firstReleaseId);
  const y = release?.date ? Number(release.date.slice(0, 4)) : Number.NaN;
  return Number.isFinite(y) ? y : undefined;
}

/**
 * 動画と曲の組ごとの年: ライブ・番組出演などの記録で、題名から公演・放送の年が分かればその年
 * （`performanceYear`）、なければ曲の初出年（`songYear`）。曲タグのないライブなどは、公演年の「曲名なし」の枠に入る。
 */
export function buildYearIndex(videos: Record<string, Video>, videoTags: Record<string, VideoTagging>): YearIndex {
  // 曲ごと・年ごとに動画を集める。同じ曲でも、スタジオ版は初出年に、ライブ版は公演年に入る。
  const entries = new Map<string, PlayableSong>();
  const songsByYear = new Map<number, PlayableSong[]>();
  for (const [videoId, tagging] of Object.entries(videoTags)) {
    const video = videos[videoId];
    if (!video) continue;
    const liveYear = performanceYear(video.title, tagging);
    for (const songId of tagging.songIds) {
      const song = catalogIndex.songsById.get(songId);
      if (!song) continue;
      const year = liveYear ?? songYear(song);
      if (year == null) continue;
      const key = `${year}\u0000${songId}`;
      const entry = entries.get(key);
      if (entry) {
        if (!entry.videoIds.includes(videoId)) entry.videoIds.push(videoId);
        continue;
      }
      const created: PlayableSong = { song, year, videoIds: [videoId] };
      entries.set(key, created);
      const list = songsByYear.get(year);
      if (list) list.push(created);
      else songsByYear.set(year, [created]);
    }
  }

  for (const list of songsByYear.values()) {
    list.sort((a, b) => a.song.title.localeCompare(b.song.title, "ja"));
  }

  // 曲タグのない（カタログの曲に当たらない）ライブ・番組出演の動画は、公演年の「曲名なし」の枠に入れる。枠は曲の後ろに置く。
  const untitled = new Map<number, string[]>();
  for (const video of Object.values(videos)) {
    const tagging = videoTags[video.id];
    if (tagging?.songIds.some((id) => catalogIndex.songsById.has(id))) continue;
    const year = performanceYear(video.title, tagging);
    if (year == null) continue;
    const ids = untitled.get(year);
    if (ids) ids.push(video.id);
    else untitled.set(year, [video.id]);
  }
  for (const [year, videoIds] of untitled) {
    const entry: PlayableSong = { song: untitledLiveSong(), year, videoIds };
    const list = songsByYear.get(year);
    if (list) list.push(entry);
    else songsByYear.set(year, [entry]);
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

export type YearPlaylist = { year: number; videoIds: string[] };

/** 年ごとの自動プレイリスト。再生できる動画がある年だけを、新しい年から返す。 */
export function yearPlaylists(
  index: YearIndex,
  videos: Record<string, Video>,
  blocked: ReadonlySet<string>,
): YearPlaylist[] {
  const lists: YearPlaylist[] = [];
  for (const { year } of index.bars) {
    const videoIds = videosForYear(index, year).filter((id) => videos[id] && !blocked.has(id));
    if (videoIds.length > 0) lists.push({ year, videoIds });
  }
  return lists.sort((a, b) => b.year - a.year);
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
