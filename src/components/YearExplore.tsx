import { useEffect, useMemo, useRef, useState } from "react";
import { buildYearIndex, pickRandomSelection, videosForYear } from "../catalog/yearIndex";
import type { VideoTagging } from "../catalog/types";
import type { Playlist, Video } from "../storage/types";
import { PlaylistCard, playlistCoverUrl } from "./PlaylistCard";
import { YearBars } from "./YearBars";
import { YearPanel } from "./YearPanel";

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
  const seeded = useRef(false);
  const onYearQueueRef = useRef(onYearQueue);
  onYearQueueRef.current = onYearQueue;
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null);

  // 年の索引はライブラリの読み込みが済むまで空なので、最初に曲のある年が現れた時点で一度だけ選ぶ。
  useEffect(() => {
    if (seeded.current) return;
    const pick = pickRandomSelection(index);
    if (!pick) return;
    seeded.current = true;
    setSelectedYear(pick.year);
    setSelectedSongId(pick.songId);
  }, [index]);

  const yearSongs = selectedYear == null ? [] : (index.songsByYear.get(selectedYear) ?? []);
  const yearVideoIds = useMemo(() => (selectedYear == null ? [] : videosForYear(index, selectedYear)), [index, selectedYear]);
  const playableIds = useMemo(
    () => yearVideoIds.filter((id) => videos[id] && !blocked.has(id)),
    [yearVideoIds, videos, blocked],
  );

  useEffect(() => {
    if (selectedYear == null) {
      onYearQueueRef.current?.(null);
      return;
    }
    onYearQueueRef.current?.({ year: selectedYear, videoIds: playableIds });
  }, [playableIds, selectedYear]);

  if (index.bars.length === 0 && savedPlaylists.length === 0) return null;

  const yearPos = index.bars.findIndex((bar) => bar.year === selectedYear);
  const prevBar = yearPos > 0 ? index.bars[yearPos - 1] : undefined;
  const nextBar = yearPos >= 0 ? index.bars[yearPos + 1] : undefined;

  function selectYear(year: number) {
    setSelectedYear(year);
    setSelectedSongId(null);
    onSelectYear?.();
  }

  return (
    <section className="year-explore" aria-label="年で探す">
      {index.bars.length > 0 ? (
        <div className="year-explore-years">
          <p className="year-explore-kicker">年で探す</p>
          <YearBars rows={index.bars} selectedYear={selectedYear} onSelectYear={selectYear} />
          {selectedYear != null ? (
            <YearPanel
              year={selectedYear}
              songs={yearSongs}
              videoCount={yearVideoIds.length}
              playableIds={playableIds}
              selectedSongId={selectedSongId}
              videos={videos}
              videoTags={videoTags}
              blocked={blocked}
              watchCounts={watchCounts}
              hasPrev={prevBar != null}
              hasNext={nextBar != null}
              onPrev={() => prevBar && selectYear(prevBar.year)}
              onNext={() => nextBar && selectYear(nextBar.year)}
              onSelectSong={setSelectedSongId}
              onPlayYear={() => onOpenYearPlaylist(selectedYear, playableIds)}
              onPlay={onPlay}
            />
          ) : (
            <p className="year-explore-hint">棒をクリックして年を選ぶと、その年の曲が並びます。</p>
          )}
        </div>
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
      </div>
    </section>
  );
}
