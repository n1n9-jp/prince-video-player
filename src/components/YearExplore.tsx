import { useEffect, useMemo, useRef, useState } from "react";
import { buildYearIndex, parseYearPlaylistId, pickRandomSelection, videosForYear, yearPlaylists } from "../catalog/yearIndex";
import type { VideoTagging } from "../catalog/types";
import type { Playlist, Video } from "../storage/types";
import { PlaylistCard, playlistCoverUrl } from "./PlaylistCard";
import { kindClass, kindLabel } from "./TagRow";
import { VideoCard } from "./VideoCard";
import { YearBars } from "./YearBars";

type Props = {
  videos: Record<string, Video>;
  videoTags: Record<string, VideoTagging>;
  unplayableIds: string[];
  watchCounts: Record<string, number>;
  savedPlaylists: Playlist[];
  activePlaylistId: string | null;
  onPlay: (video: Video) => void;
  onOpenYearPlaylist: (year: number, videoIds: string[]) => void;
  onOpenSavedPlaylist: (id: string) => void;
  onYearQueue?: (queue: { year: number; videoIds: string[] } | null) => void;
  onSelectYear?: () => void;
};

export function YearExplore({
  videos,
  videoTags,
  unplayableIds,
  watchCounts,
  savedPlaylists,
  activePlaylistId,
  onPlay,
  onOpenYearPlaylist,
  onOpenSavedPlaylist,
  onYearQueue,
  onSelectYear,
}: Props) {
  const index = useMemo(() => buildYearIndex(videos, videoTags), [videos, videoTags]);
  const blocked = useMemo(() => new Set(unplayableIds), [unplayableIds]);
  const autoPlaylists = useMemo(() => yearPlaylists(index, videos, unplayableIds), [index, videos, unplayableIds]);
  const seeded = useRef(false);
  const onYearQueueRef = useRef(onYearQueue);
  onYearQueueRef.current = onYearQueue;
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null);

  if (!seeded.current && index.bars.length > 0) {
    const pick = pickRandomSelection(index);
    if (pick) {
      seeded.current = true;
      setSelectedYear(pick.year);
      setSelectedSongId(pick.songId);
    }
  }

  const yearSongs = selectedYear == null ? [] : (index.songsByYear.get(selectedYear) ?? []);
  const selectedSong = yearSongs.find((entry) => entry.song.id === selectedSongId);
  const selectedVideos = (selectedSong?.videoIds ?? [])
    .map((id) => videos[id])
    .filter((video): video is Video => Boolean(video));

  useEffect(() => {
    if (selectedYear == null) {
      onYearQueueRef.current?.(null);
      return;
    }
    const videoIds = videosForYear(index, selectedYear).filter((id) => videos[id] && !blocked.has(id));
    onYearQueueRef.current?.({ year: selectedYear, videoIds });
  }, [blocked, index, selectedYear, videos]);

  if (index.bars.length === 0 && savedPlaylists.length === 0) return null;

  function selectYear(year: number) {
    setSelectedYear(year);
    setSelectedSongId(null);
    onSelectYear?.();
  }

  function openYearPlaylist(list: Playlist) {
    const year = parseYearPlaylistId(list.id);
    if (year == null) return;
    if (year !== selectedYear) selectYear(year);
    onOpenYearPlaylist(year, list.videoIds);
  }

  return (
    <section className="year-explore" aria-label="年で探す">
      {index.bars.length > 0 ? (
        <>
          <p className="year-explore-kicker">年で探す</p>
          <YearBars rows={index.bars} selectedYear={selectedYear} onSelectYear={selectYear} />
        </>
      ) : null}
      <div className="browse-playlists">
        <p className="year-explore-kicker">プレイリスト</p>
        <div className="browse-playlists-group">
          <header className="shelf-head">
            <h2>リスト</h2>
            <p>手動 · {savedPlaylists.length}</p>
          </header>
          {savedPlaylists.length === 0 ? (
            <p className="empty">編集ページでリストを作ると、ここに並びます。</p>
          ) : (
            <div className="video-grid">
              {savedPlaylists.map((list) => (
                <PlaylistCard
                  key={list.id}
                  title={list.name}
                  meta={`リスト · ${list.videoIds.length} 本`}
                  thumbnailUrl={playlistCoverUrl(list.videoIds, videos)}
                  active={list.id === activePlaylistId}
                  onOpen={() => onOpenSavedPlaylist(list.id)}
                />
              ))}
            </div>
          )}
        </div>
        {autoPlaylists.length > 0 ? (
          <div className="browse-playlists-group">
            <header className="shelf-head">
              <h2>年</h2>
              <p>自動 · {autoPlaylists.length}</p>
            </header>
            <div className="video-grid">
              {autoPlaylists.map((list) => (
                <PlaylistCard
                  key={list.id}
                  title={list.name}
                  meta={`自動プレイリスト · ${list.videoIds.length} 本`}
                  thumbnailUrl={playlistCoverUrl(list.videoIds, videos)}
                  active={list.id === activePlaylistId}
                  onOpen={() => openYearPlaylist(list)}
                />
              ))}
            </div>
          </div>
        ) : null}
      </div>
      {index.bars.length > 0 ? (
        selectedYear != null ? (
          <div className="year-explore-year">
            <p className="year-explore-caption">
              {selectedYear} · {yearSongs.length}曲
            </p>
            <div className="year-explore-songs">
              {yearSongs.map((entry) => {
                const on = entry.song.id === selectedSongId;
                return (
                  <button
                    key={entry.song.id}
                    type="button"
                    className={`tag-chip ${kindClass(entry.song.kind)}${on ? " now" : ""}`}
                    title={kindLabel(entry.song.kind)}
                    aria-pressed={on}
                    onClick={() => setSelectedSongId(entry.song.id)}
                  >
                    {entry.song.title}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="year-explore-hint">棒をクリックして年を選ぶと、その年の曲が並びます。</p>
        )
      ) : null}
      {selectedSong ? (
        <div className="year-explore-library">
          <header className="shelf-head">
            <h2>{selectedSong.song.title}</h2>
            <p>{selectedVideos.length} 本</p>
          </header>
          {selectedVideos.length === 0 ? (
            <p className="empty">この曲の動画はライブラリにありません。</p>
          ) : (
            <div className="video-grid">
              {selectedVideos.map((video) => {
                const unplayable = blocked.has(video.id);
                const count = watchCounts[video.id] ?? 0;
                return (
                  <VideoCard
                    key={video.id}
                    video={video}
                    tagging={videoTags[video.id]}
                    meta={unplayable ? "埋込不可" : count > 0 ? `視聴 ${count} 回` : undefined}
                    onOpen={() => {
                      if (!unplayable) onPlay(video);
                    }}
                  />
                );
              })}
            </div>
          )}
        </div>
      ) : selectedYear != null ? (
        <p className="year-explore-hint">曲をクリックすると、ライブラリの動画がカードで並びます。</p>
      ) : null}
    </section>
  );
}
