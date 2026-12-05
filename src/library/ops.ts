import { addManualSong, applyAutoTags, removeManualSong } from "../catalog/tagging";
import { emptyState, type AppState, type Playlist, type Video } from "../storage/types";

// Pure edits on the library and saved playlists. Each returns the same
// reference when nothing changes, so callers can skip re-renders and syncs.

export function swapAt<T>(array: T[], i: number, j: number): T[] {
  if (i === j || i < 0 || j < 0 || i >= array.length || j >= array.length) return array;
  const next = [...array];
  const a = next[i] as T;
  next[i] = next[j] as T;
  next[j] = a;
  return next;
}

export function updatePlaylist(
  s: AppState,
  playlistId: string | null,
  fn: (playlist: Playlist) => Playlist,
): AppState {
  if (!playlistId) return s;
  const index = s.playlists.findIndex((p) => p.id === playlistId);
  const current = s.playlists[index];
  if (!current) return s;
  const next = fn(current);
  if (next === current) return s;
  const playlists = [...s.playlists];
  playlists[index] = next;
  return { ...s, playlists };
}

function sameVideo(a: Video | undefined, b: Video): boolean {
  return (
    a !== undefined &&
    a.id === b.id &&
    a.title === b.title &&
    a.channelTitle === b.channelTitle &&
    a.thumbnailUrl === b.thumbnailUrl
  );
}

export function addVideo(s: AppState, video: Video): AppState {
  if (sameVideo(s.videos[video.id], video)) return s;
  const videos = { ...s.videos, [video.id]: video };
  return { ...s, videos, videoTags: applyAutoTags(videos, s.videoTags) };
}

export function addVideos(s: AppState, videos: Video[]): AppState {
  let next: Record<string, Video> | null = null;
  for (const video of videos) {
    if (s.unplayableIds.includes(video.id)) continue;
    if ((next ?? s.videos)[video.id]) continue;
    next ??= { ...s.videos };
    next[video.id] = video;
  }
  if (!next) return s;
  return { ...s, videos: next, videoTags: applyAutoTags(next, s.videoTags) };
}

export function addToPlaylist(s: AppState, playlistId: string | null, videoId: string): AppState {
  if (s.unplayableIds.includes(videoId)) return s;
  return updatePlaylist(s, playlistId, (p) =>
    p.videoIds.includes(videoId) ? p : { ...p, videoIds: [...p.videoIds, videoId] },
  );
}

export function removeVideo(s: AppState, videoId: string): AppState {
  const inVideos = videoId in s.videos;
  const inTags = videoId in s.videoTags;
  const inPlaylists = s.playlists.some((p) => p.videoIds.includes(videoId));
  const isCurrent = s.currentVideoId === videoId;
  if (!inVideos && !inTags && !inPlaylists && !isCurrent) return s;
  let videos = s.videos;
  if (inVideos) {
    videos = { ...s.videos };
    delete videos[videoId];
  }
  let videoTags = s.videoTags;
  if (inTags) {
    videoTags = { ...s.videoTags };
    delete videoTags[videoId];
  }
  const playlists = inPlaylists
    ? s.playlists.map((p) =>
        p.videoIds.includes(videoId) ? { ...p, videoIds: p.videoIds.filter((id) => id !== videoId) } : p,
      )
    : s.playlists;
  return { ...s, videos, videoTags, playlists, currentVideoId: isCurrent ? null : s.currentVideoId };
}

/**
 * Removes a video from one playlist only. It does not touch currentVideoId: whether playback
 * stops depends on what is playing, which the caller (removeFromPlaylistSession) decides.
 */
export function removeFromPlaylist(s: AppState, playlistId: string | null, videoId: string): AppState {
  return updatePlaylist(s, playlistId, (p) =>
    p.videoIds.includes(videoId) ? { ...p, videoIds: p.videoIds.filter((id) => id !== videoId) } : p,
  );
}

export function moveInPlaylist(
  s: AppState,
  playlistId: string | null,
  index: number,
  direction: -1 | 1,
): AppState {
  return updatePlaylist(s, playlistId, (p) => {
    const videoIds = swapAt(p.videoIds, index, index + direction);
    return videoIds === p.videoIds ? p : { ...p, videoIds };
  });
}

export function movePlaylist(s: AppState, playlistId: string | null, direction: -1 | 1): AppState {
  const index = s.playlists.findIndex((p) => p.id === playlistId);
  if (index < 0) return s;
  const playlists = swapAt(s.playlists, index, index + direction);
  return playlists === s.playlists ? s : { ...s, playlists };
}

export function createPlaylist(s: AppState, id: string): AppState {
  return {
    ...s,
    playlists: [...s.playlists, { id, name: `List ${s.playlists.length + 1}`, videoIds: [] }],
    activePlaylistId: id,
  };
}

export function renamePlaylist(s: AppState, playlistId: string | null, name: string): AppState {
  const trimmed = name.trim();
  if (!trimmed) return s;
  return updatePlaylist(s, playlistId, (p) => (p.name === trimmed ? p : { ...p, name: trimmed }));
}

/** Deletes a playlist. Like removeFromPlaylist, it leaves currentVideoId to the caller. */
export function deletePlaylist(s: AppState, playlistId: string | null): AppState {
  if (!s.playlists.some((p) => p.id === playlistId)) return s;
  const remaining = s.playlists.filter((p) => p.id !== playlistId);
  if (remaining.length === 0) {
    const fresh = emptyState();
    return { ...s, playlists: fresh.playlists, activePlaylistId: fresh.activePlaylistId };
  }
  return { ...s, playlists: remaining, activePlaylistId: remaining[0]?.id ?? null };
}

export function addSongTag(s: AppState, videoId: string, songId: string): AppState {
  const current = s.videoTags[videoId];
  if (current?.source === "manual" && current.songIds.includes(songId)) return s;
  return { ...s, videoTags: { ...s.videoTags, [videoId]: addManualSong(current, songId) } };
}

export function removeSongTag(s: AppState, videoId: string, songId: string): AppState {
  const current = s.videoTags[videoId];
  if (!current) return s;
  if (current.source === "manual" && !current.songIds.includes(songId)) return s;
  const next = removeManualSong(current, songId);
  const videoTags = { ...s.videoTags };
  if (next) videoTags[videoId] = next;
  else delete videoTags[videoId];
  return { ...s, videoTags };
}

export function incrementWatch(s: AppState, videoId: string): AppState {
  return { ...s, watchCounts: { ...s.watchCounts, [videoId]: (s.watchCounts[videoId] ?? 0) + 1 } };
}

/** Lifts an embed-blocked mark, e.g. one set by a temporary network or region failure. */
export function clearUnplayable(s: AppState, videoId: string): AppState {
  if (!s.unplayableIds.includes(videoId)) return s;
  return { ...s, unplayableIds: s.unplayableIds.filter((id) => id !== videoId) };
}
