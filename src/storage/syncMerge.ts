import { hydrateState } from "./hydrate";
import type { AppState } from "./types";

// Take the larger count per video. Ids missing from the catalog are kept.
// Returns `local` itself when nothing grew, so an unchanged merge keeps its reference.
function mergeWatchCounts(local: Record<string, number>, remote: Record<string, number>): Record<string, number> {
  let merged: Record<string, number> | null = null;
  for (const [id, count] of Object.entries(remote)) {
    const current = (merged ?? local)[id];
    if (current !== undefined && current >= count) continue;
    merged ??= { ...local };
    merged[id] = count;
  }
  return merged ?? local;
}

// Fold a freshly fetched library into the local state. This is not a three-way merge.
// The catalog (videos, playlists, unplayableIds, videoTags) is taken whole from the
// remote only when remote.dataRev > local.dataRev; otherwise the local catalog is kept
// as is. dataRev just counts edits (+1 per edit), so if two devices edit from the same
// revision, the side with more edits wins and the other side's catalog edits are
// dropped; on a tie the local catalog is kept, so the remote's edits are dropped.
// worker/index.ts compares dataRev the same way on save (a lower incoming dataRev keeps
// the server's catalog). Watch counts take the larger value per video, and everything
// else stays local. Returns `local` itself when nothing changes.
//
// With `catalog: "remote"` the remote catalog (and its dataRev) is taken whatever the
// dataRev comparison says. Use it when the server has refused the local catalog
// (a 409 on save): the server's copy is the one that stands. Watch counts and the
// local-only fields are merged the same way as without the option.
export type MergeOptions = { catalog?: "byRev" | "remote" };

export function mergeRemote(local: AppState, remote: AppState, options?: MergeOptions): AppState {
  const watchCounts = mergeWatchCounts(local.watchCounts, remote.watchCounts);

  let next: AppState = local;
  if (options?.catalog === "remote" || remote.dataRev > local.dataRev) {
    const adopted = hydrateState(remote);
    next = {
      ...local,
      videos: adopted.videos,
      playlists: adopted.playlists,
      unplayableIds: adopted.unplayableIds,
      videoTags: adopted.videoTags,
      dataRev: adopted.dataRev,
    };
    if (!next.activePlaylistId || !next.playlists.some((p) => p.id === next.activePlaylistId)) {
      next.activePlaylistId = next.playlists[0]?.id ?? null;
    }
    if (next.currentVideoId && (!(next.currentVideoId in next.videos) || next.unplayableIds.includes(next.currentVideoId))) {
      next.currentVideoId = null;
    }
  }

  if (watchCounts !== local.watchCounts) {
    if (next === local) next = { ...local };
    next.watchCounts = watchCounts;
  }
  return next;
}
