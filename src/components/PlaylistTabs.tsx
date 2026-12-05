import type { Playlist } from "../storage/types";

type Props = {
  playlists: Playlist[];
  activePlaylistId: string | null;
  /** 再生中の元のタブ。「再生中」の印を付ける。 */
  playingId?: string | null;
  onSelect: (id: string) => void;
  onCreate?: () => void;
  onMove?: (direction: -1 | 1) => void;
  editable?: boolean;
};

export function PlaylistTabs({
  playlists,
  activePlaylistId,
  playingId = null,
  onSelect,
  onCreate,
  onMove,
  editable = false,
}: Props) {
  const index = playlists.findIndex((playlist) => playlist.id === activePlaylistId);
  const activeName = playlists[index]?.name ?? "";
  const canMove = Boolean(editable && onMove && playlists.length > 1 && index >= 0);

  return (
    <div className="playlist-switch">
      {playlists.map((playlist) => (
        <button
          key={playlist.id}
          type="button"
          className={playlist.id === activePlaylistId ? "chip on" : "chip"}
          aria-pressed={playlist.id === activePlaylistId}
          // 名前と印が続けて読まれないよう、区切って読み上げさせる。
          aria-label={playlist.id === playingId ? `${playlist.name}、再生中` : undefined}
          onClick={() => onSelect(playlist.id)}
        >
          {playlist.name}
          {playlist.id === playingId ? <span className="chip-playing">再生中</span> : null}
        </button>
      ))}
      {editable && onCreate ? (
        <button type="button" className="chip" aria-label="プレイリストを追加" onClick={onCreate}>
          ＋
        </button>
      ) : null}
      {canMove && onMove ? (
        <span className="playlist-order">
          <button
            type="button"
            className="btn-text"
            aria-label={`${activeName} を左へ移動`}
            onClick={() => onMove(-1)}
            disabled={index === 0}
          >
            左へ
          </button>
          <button
            type="button"
            className="btn-text"
            aria-label={`${activeName} を右へ移動`}
            onClick={() => onMove(1)}
            disabled={index === playlists.length - 1}
          >
            右へ
          </button>
        </span>
      ) : null}
    </div>
  );
}
