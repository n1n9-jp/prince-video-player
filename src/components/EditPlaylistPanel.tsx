import type { FormEvent } from "react";
import type { Playlist, Video } from "../storage/types";
import { PlaylistQueue } from "./PlaylistQueue";
import { PlaylistTabs } from "./PlaylistTabs";

type Props = {
  playlists: Playlist[];
  activePlaylistId: string | null;
  videos: Record<string, Video>;
  watchCounts: Record<string, number>;
  currentVideoId: string | null;
  onSelectPlaylist: (id: string) => void;
  onCreatePlaylist: () => void;
  onMovePlaylist: (direction: -1 | 1) => void;
  onRenamePlaylist: (name: string) => void;
  onDeletePlaylist: () => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onRemove: (videoId: string) => void;
  /** 行から再生する。そのプレイリストを再生の元にする。 */
  onPlay: (playlistId: string, videoId: string) => void;
};

export function EditPlaylistPanel({
  playlists,
  activePlaylistId,
  videos,
  watchCounts,
  currentVideoId,
  onSelectPlaylist,
  onCreatePlaylist,
  onMovePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onMove,
  onRemove,
  onPlay,
}: Props) {
  const active = playlists.find((p) => p.id === activePlaylistId) ?? null;
  const videoIds = active?.videoIds ?? [];

  function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("name");
    if (input instanceof HTMLInputElement) onRenamePlaylist(input.value);
  }

  function handleDelete() {
    if (!active) return;
    if (window.confirm(`プレイリスト「${active.name}」を削除しますか？`)) onDeletePlaylist();
  }

  return (
    <section className="playlist-dock playlist-editor">
      <header className="playlist-dock-head">
        <div>
          <h2>{active?.name ?? "プレイリスト"}</h2>
          <p>{videoIds.length} 本</p>
        </div>
      </header>
      <PlaylistTabs
        playlists={playlists}
        activePlaylistId={activePlaylistId}
        onSelect={onSelectPlaylist}
        onCreate={onCreatePlaylist}
        onMove={onMovePlaylist}
        editable
      />
      {active ? (
        <form className="row-form" onSubmit={handleRename}>
          <input name="name" defaultValue={active.name} key={active.id} aria-label="プレイリスト名" />
          <button type="submit" className="btn-text">
            改名
          </button>
          <button
            type="button"
            className="btn-text"
            aria-label={`プレイリスト ${active.name} を削除`}
            onClick={handleDelete}
          >
            削除
          </button>
        </form>
      ) : null}
      <PlaylistQueue
        videoIds={videoIds}
        videos={videos}
        watchCounts={watchCounts}
        currentVideoId={currentVideoId}
        emptyHint="ライブラリから「リストへ追加」を押すと、このプレイリストに入ります。"
        onPlay={(videoId) => {
          if (active) onPlay(active.id, videoId);
        }}
        renderRowActions={(video, videoId, index) => (
          <div className="queue-actions">
            <button
              type="button"
              className="btn-text"
              aria-label={`${video.title} を上へ移動`}
              onClick={() => onMove(index, -1)}
              disabled={index === 0}
            >
              上へ
            </button>
            <button
              type="button"
              className="btn-text"
              aria-label={`${video.title} を下へ移動`}
              onClick={() => onMove(index, 1)}
              disabled={index === videoIds.length - 1}
            >
              下へ
            </button>
            <button
              type="button"
              className="btn-text"
              aria-label={`${video.title} をリストから削除`}
              onClick={() => onRemove(videoId)}
            >
              削除
            </button>
          </div>
        )}
      />
    </section>
  );
}
