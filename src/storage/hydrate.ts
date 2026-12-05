import { applyAutoTags } from "../catalog/tagging";
import { emptyState, type AppState } from "./types";

// Make sure there is a playlist and that activePlaylistId points at one.
function withPlaylist(state: AppState): AppState {
  if (state.playlists.length === 0) {
    const fresh = emptyState();
    return {
      ...state,
      playlists: fresh.playlists,
      activePlaylistId: fresh.activePlaylistId,
    };
  }
  if (!state.activePlaylistId || !state.playlists.some((p) => p.id === state.activePlaylistId)) {
    return { ...state, activePlaylistId: state.playlists[0]?.id ?? null };
  }
  return state;
}

// Known-unplayable videos never stay in a queue, and cannot be the current video.
function stripUnplayableFromPlaylists(state: AppState): AppState {
  if (state.unplayableIds.length === 0) return state;
  const blocked = new Set(state.unplayableIds);
  return {
    ...state,
    playlists: state.playlists.map((playlist) => ({
      ...playlist,
      videoIds: playlist.videoIds.filter((id) => !blocked.has(id)),
    })),
    currentVideoId: state.currentVideoId && blocked.has(state.currentVideoId) ? null : state.currentVideoId,
  };
}

function withAutoTags(state: AppState): AppState {
  try {
    return { ...state, videoTags: applyAutoTags(state.videos, state.videoTags) };
  } catch {
    return state;
  }
}

export function hydrateState(parsed: AppState): AppState {
  return withAutoTags(stripUnplayableFromPlaylists(withPlaylist(parsed)));
}
