import { useEffect, useMemo, useRef, useState } from "react";
import { catalogIndex } from "../catalog";
import { buildYearIndex, pickRandomSelection, videosForYear, yearPlaylistId, yearPlaylists } from "../catalog/yearIndex";
import type { VideoTagging } from "../catalog/types";
import { buildSearchIndex, searchVideos } from "../library/search";
import type { Playlist, Video } from "../storage/types";
import { LibrarySearchResults } from "./LibrarySearchResults";
import { PlaylistCard, playlistCoverUrl } from "./PlaylistCard";
import { YearBars } from "./YearBars";
import { YearPanel } from "./YearPanel";

type Props = {
  videos: Record<string, Video>;
  videoTags: Record<string, VideoTagging>;
  unplayableIds: string[];
  watchCounts: Record<string, number>;
  savedPlaylists: Playlist[];
  /** 再生中のキューの元（保存したリストの ID か、年なら `year-<年>`）。再生していなければ null。 */
  playingPlaylistId: string | null;
  /** 年パネルのカード。選択中の年を再生の元にして、その動画から再生する。 */
  onPlay: (year: number, playableIds: string[], video: Video) => void;
  /** 検索結果のカード用。選択中の年の続きへは切り替えず、その1本だけを再生する。 */
  onPlaySearchResult: (video: Video) => void;
  onOpenYearPlaylist: (year: number, videoIds: string[]) => void;
  onOpenSavedPlaylist: (id: string) => void;
  /** 選択中の年を知らせる（表示と既定の候補用）。再生中のキューは変えない。 */
  onYearQueue?: (queue: { year: number; videoIds: string[] } | null) => void;
};

const EMPTY_SET: ReadonlySet<string> = new Set();

export function YearExplore({
  videos,
  videoTags,
  unplayableIds,
  watchCounts,
  savedPlaylists,
  playingPlaylistId,
  onPlay,
  onPlaySearchResult,
  onOpenYearPlaylist,
  onOpenSavedPlaylist,
  onYearQueue,
}: Props) {
  const index = useMemo(() => buildYearIndex(videos, videoTags), [videos, videoTags]);
  const blocked = useMemo(() => new Set(unplayableIds), [unplayableIds]);
  const autoPlaylists = useMemo(() => yearPlaylists(index, videos, blocked), [index, videos, blocked]);
  const seeded = useRef(false);
  const onYearQueueRef = useRef(onYearQueue);
  onYearQueueRef.current = onYearQueue;
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [applied, setApplied] = useState("");

  // 年の索引はライブラリの読み込みが済むまで空なので、最初に曲のある年が現れた時点で一度だけ選ぶ。
  useEffect(() => {
    if (seeded.current) return;
    const pick = pickRandomSelection(index);
    if (!pick) return;
    seeded.current = true;
    setSelectedYear(pick.year);
    setSelectedSongId(pick.songId);
  }, [index]);

  useEffect(() => {
    const timer = window.setTimeout(() => setApplied(query), 150);
    return () => window.clearTimeout(timer);
  }, [query]);

  const searching = applied.trim() !== "";
  const searchIndex = useMemo(
    () => buildSearchIndex(Object.values(videos), videoTags, catalogIndex),
    [videos, videoTags],
  );
  const results = useMemo(
    () =>
      searching
        ? searchVideos(
            searchIndex,
            { query: applied, kind: "all", showListed: true, showUnplayable: false, playlistIds: EMPTY_SET, blockedIds: blocked },
            catalogIndex,
          )
        : [],
    [searching, searchIndex, applied, blocked],
  );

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

  if (index.bars.length === 0 && savedPlaylists.length === 0 && Object.keys(videos).length === 0) return null;

  const yearPos = index.bars.findIndex((bar) => bar.year === selectedYear);
  const prevBar = yearPos > 0 ? index.bars[yearPos - 1] : undefined;
  const nextBar = yearPos >= 0 ? index.bars[yearPos + 1] : undefined;

  function selectYear(year: number) {
    setSelectedYear(year);
    setSelectedSongId(null);
  }

  return (
    <section className="year-explore" aria-label="年で探す">
      <div className="browse-search">
        <input
          type="search"
          value={query}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="ライブラリを検索（タイトル、チャンネル、曲名）"
          aria-label="ライブラリを検索"
        />
        {query !== "" ? (
          <button type="button" className="btn-text" onClick={() => setQuery("")}>
            クリア
          </button>
        ) : null}
      </div>
      {searching ? (
        <LibrarySearchResults
          key={applied}
          results={results}
          videoTags={videoTags}
          watchCounts={watchCounts}
          onPlay={onPlaySearchResult}
        />
      ) : (
        <>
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
                  onPlay={(video) => onPlay(selectedYear, playableIds, video)}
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
                      active={list.id === playingPlaylistId}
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
                  {autoPlaylists.map(({ year, videoIds }) => (
                    <PlaylistCard
                      key={yearPlaylistId(year)}
                      title={`${year}年`}
                      meta={`自動プレイリスト · ${videoIds.length} 本`}
                      thumbnailUrl={playlistCoverUrl(videoIds, videos)}
                      active={yearPlaylistId(year) === playingPlaylistId}
                      onOpen={() => onOpenYearPlaylist(year, videoIds)}
                    />
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
