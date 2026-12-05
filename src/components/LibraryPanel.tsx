import { useEffect, useMemo, useRef, useState } from "react";
import { catalogIndex } from "../catalog";
import type { VideoTagging } from "../catalog/types";
import { buildSearchIndex, searchVideos, type KindFilter } from "../library/search";
import type { Playlist, Video } from "../storage/types";
import { VideoCard } from "./VideoCard";

const PAGE_SIZE = 60;

type Props = {
  videos: Video[];
  playlists: Playlist[];
  activePlaylistId: string | null;
  playlistIds: Set<string>;
  unplayableIds: string[];
  watchCounts: Record<string, number>;
  videoTags: Record<string, VideoTagging>;
  onSelectPlaylist: (id: string) => void;
  onOpenPlaylistTab: () => void;
  onPlay: (video: Video) => void;
  onAddToPlaylist: (videoId: string) => void;
  onRemoveFromLibrary: (videoId: string) => void;
  onClearUnplayable: (videoId: string) => void;
  onAddSongTag: (videoId: string, songId: string) => void;
  onRemoveSongTag: (videoId: string, songId: string) => void;
};

export function LibraryPanel({
  videos,
  playlists,
  activePlaylistId,
  playlistIds,
  unplayableIds,
  watchCounts,
  videoTags,
  onSelectPlaylist,
  onOpenPlaylistTab,
  onPlay,
  onAddToPlaylist,
  onRemoveFromLibrary,
  onClearUnplayable,
  onAddSongTag,
  onRemoveSongTag,
}: Props) {
  const blocked = useMemo(() => new Set(unplayableIds), [unplayableIds]);
  const target = playlists.find((playlist) => playlist.id === activePlaylistId);
  const hasTarget = target !== undefined;
  const [kind, setKind] = useState<KindFilter>("all");
  const [query, setQuery] = useState("");
  const [applied, setApplied] = useState("");
  const [showListed, setShowListed] = useState(true);
  const [showUnplayable, setShowUnplayable] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setApplied(query), 150);
    return () => window.clearTimeout(timer);
  }, [query]);

  const searchIndex = useMemo(() => buildSearchIndex(videos, videoTags, catalogIndex), [videos, videoTags]);

  const visible = useMemo(
    () =>
      searchVideos(
        searchIndex,
        { query: applied, kind, showListed, showUnplayable, playlistIds, blockedIds: blocked },
        catalogIndex,
      ),
    [searchIndex, playlistIds, blocked, showListed, showUnplayable, kind, applied],
  );

  const [limit, setLimit] = useState(PAGE_SIZE);
  // Back to the first page whenever the filter changes (state adjusted during render).
  const filterKey = `${applied}\u0000${kind}\u0000${showListed}\u0000${showUnplayable}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey);
    setLimit(PAGE_SIZE);
  }

  const shown = useMemo(() => visible.slice(0, limit), [visible, limit]);
  const hasMore = visible.length > shown.length;

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = sentinelRef.current;
    if (!hasMore || !node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setLimit((value) => value + PAGE_SIZE);
      },
      { rootMargin: "0px 0px 800px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
    // shown.length is a dependency so the observer re-arms after each page and fires again if the sentinel is still near.
  }, [hasMore, shown.length]);

  return (
    <section className="shelf">
      <header className="shelf-head">
        <h2>ライブラリ</h2>
        <p>
          {visible.length}
          {visible.length !== videos.length ? ` / ${videos.length}` : ""} 本
        </p>
      </header>
      <div className="library-filters">
        <div className="library-target">
          {playlists.length === 0 ? (
            <>
              <span className="library-target-label">追加先</span>
              <span className="library-target-none">プレイリストがありません</span>
              <button type="button" className="btn-text" onClick={onOpenPlaylistTab}>
                プレイリストのタブへ
              </button>
            </>
          ) : (
            <>
              <label htmlFor="library-target-select" className="library-target-label">
                追加先
              </label>
              <select
                id="library-target-select"
                value={hasTarget ? (activePlaylistId ?? "") : ""}
                onChange={(event) => onSelectPlaylist(event.target.value)}
              >
                {hasTarget ? null : (
                  <option value="" disabled>
                    選んでください
                  </option>
                )}
                {playlists.map((playlist) => (
                  <option key={playlist.id} value={playlist.id}>
                    {playlist.name}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
        <input
          value={query}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="タイトル、チャンネル、ID、曲名"
          aria-label="ライブラリ内を探す"
        />
        <select value={kind} onChange={(event) => setKind(event.target.value as KindFilter)} aria-label="タグ種別">
          <option value="all">すべて</option>
          <option value="official">公式</option>
          <option value="live">ライブ</option>
          <option value="unreleased">未発表</option>
          <option value="cover">カバー</option>
        </select>
        <button
          type="button"
          className={showListed ? "chip on" : "chip"}
          aria-pressed={showListed}
          onClick={() => setShowListed((value) => !value)}
        >
          リスト済
        </button>
        <button
          type="button"
          className={showUnplayable ? "chip on" : "chip"}
          aria-pressed={showUnplayable}
          onClick={() => setShowUnplayable((value) => !value)}
        >
          埋込不可
        </button>
      </div>
      {videos.length === 0 ? (
        <p className="empty">検索、動画ID、またはチャンネルから入れると、ここに並びます。</p>
      ) : visible.length === 0 ? (
        <p className="empty">条件に合う動画がありません。</p>
      ) : (
        <>
          <div className="video-grid">
            {shown.map((video) => {
              const inPlaylist = playlistIds.has(video.id);
              const unplayable = blocked.has(video.id);
              const count = watchCounts[video.id] ?? 0;
              return (
                <VideoCard
                  key={video.id}
                  video={video}
                  tagging={videoTags[video.id]}
                  editableTags
                  meta={unplayable ? "埋込不可" : count > 0 ? `視聴 ${count} 回` : undefined}
                  onOpen={() => {
                    if (!unplayable) onPlay(video);
                  }}
                  onAddSong={(songId) => onAddSongTag(video.id, songId)}
                  onRemoveSong={(songId) => onRemoveSongTag(video.id, songId)}
                  actions={
                    <>
                      <button
                        type="button"
                        className="btn-text"
                        disabled={inPlaylist || unplayable || !hasTarget}
                        aria-label={
                          unplayable
                            ? `${video.title} は埋込不可のため追加できません`
                            : inPlaylist
                              ? `${video.title} は追加済み`
                              : `${video.title} をリストへ追加${target ? `（${target.name}）` : ""}`
                        }
                        onClick={() => onAddToPlaylist(video.id)}
                      >
                        {unplayable ? "埋込不可" : inPlaylist ? "追加済み" : "リストへ追加"}
                      </button>
                      {unplayable ? (
                        <button
                          type="button"
                          className="btn-text"
                          aria-label={`${video.title} の埋込不可を解除`}
                          onClick={() => onClearUnplayable(video.id)}
                        >
                          埋込不可を解除
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn-text"
                        aria-label={`${video.title} をライブラリから削除`}
                        onClick={() => onRemoveFromLibrary(video.id)}
                      >
                        削除
                      </button>
                    </>
                  }
                />
              );
            })}
          </div>
          {hasMore ? (
            <div ref={sentinelRef} className="library-more">
              <button type="button" className="btn-ghost" onClick={() => setLimit((value) => value + PAGE_SIZE)}>
                さらに表示（残り {visible.length - shown.length} 本）
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
