import { useEffect, useMemo, useRef, useState } from "react";
import type { PlayerHandle } from "./components/PlayerStage";
import { Topbar } from "./components/Topbar";
import { BrowsePage } from "./pages/BrowsePage";
import { LibraryPage } from "./pages/LibraryPage";
import { WatchPage } from "./pages/WatchPage";
import { goToPage, pageFromHash, type Page } from "./page";
import { displaySource, queueIds, sourceName, watchTabs } from "./playback/session";
import { usePlaybackSession } from "./playback/usePlaybackSession";
import * as ops from "./library/ops";
import { useLibrarySync } from "./storage/useLibrarySync";
import { activePlaylist, emptyState, type AppState, type Video } from "./storage/types";
import { fetchChannelUploads, fetchVideoById, parseVideoId, searchVideos } from "./youtube/dataApi";
import { loadYoutubeApi } from "./youtube/iframePlayer";

export function App() {
  const [state, setState] = useState<AppState>(() => emptyState());
  const [searchResults, setSearchResults] = useState<Video[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [searchBusy, setSearchBusy] = useState(false);
  const [page, setPage] = useState<Page>(pageFromHash);

  const stateRef = useRef(state);
  const playerRef = useRef<PlayerHandle>(null);
  stateRef.current = state;

  function catalogChanged(prev: AppState, next: AppState): boolean {
    return (
      next.videos !== prev.videos ||
      next.playlists !== prev.playlists ||
      next.unplayableIds !== prev.unplayableIds ||
      next.videoTags !== prev.videoTags
    );
  }

  function withRev(prev: AppState, next: AppState): AppState {
    if (next === prev) return prev;
    return catalogChanged(prev, next) ? { ...next, dataRev: (prev.dataRev ?? 0) + 1 } : next;
  }

  /** Adopts server-provided state as-is (no dataRev bump). */
  function replace(next: AppState) {
    stateRef.current = next;
    setState(next);
  }

  /** Applies a local edit synchronously and returns the resulting state. */
  function update(fn: (s: AppState) => AppState): AppState {
    const prev = stateRef.current;
    const next = fn(prev);
    if (next === prev) return prev;
    const bumped = withRev(prev, next);
    stateRef.current = bumped;
    setState(bumped);
    return bumped;
  }

  const sync = useLibrarySync({ stateRef, state, replace });
  /**
   * Moves to a page when playback starts: the page state changes in the same call as the
   * session, so the player goes straight to full size without a frame of the mini player.
   * Back/forward and the nav links still arrive through hashchange.
   */
  function navigate(next: Page) {
    setPage(next);
    goToPage(next);
  }

  const playback = usePlaybackSession({ stateRef, update, playerRef, navigate });
  const { source, browseYear, sessionActive, oneShot } = playback.view;

  useEffect(() => {
    void loadYoutubeApi();
  }, []);

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // 再生中の動画がライブラリから消えたら（別の端末での削除など）止める。currentVideoId だけの変更なので
  // dataRev は増えない。同期のマージは消えた動画の currentVideoId を先に null にするので、null のままセッションが
  // 続いているときも止める。止まったあとの currentVideoId は、下の effect が入れる。
  useEffect(() => {
    playback.stopIfCurrentMissing();
  }, [state.currentVideoId, state.videos]);

  // 何も選ばれていなければ、表示中の元（再生の元、なければ既定）の1本目を入れる。
  // 編集ページの追加先とは結び付けない。再生セッションが続いているあいだは入れない（上の effect が
  // 止めるのを待つ。止まって sessionActive が変わると、依存配列を通してここがもう一度動く）。
  // こうすると、2つの effect は宣言の順番に関わらず同じ結果になる。
  useEffect(() => {
    if (state.currentVideoId || sessionActive) return;
    const first = queueIds(state, { source: displaySource(state, { source, browseYear }) })[0];
    if (!first) return;
    update((s) => (s.currentVideoId ? s : { ...s, currentVideoId: first }));
  }, [state.currentVideoId, state.playlists, state.videos, state.unplayableIds, state.activePlaylistId, source, browseYear, sessionActive]);

  const playlist = activePlaylist(state);
  const currentVideo = state.currentVideoId ? (state.videos[state.currentVideoId] ?? null) : null;

  function addToLibrary(video: Video) {
    update((s) => ops.addVideo(s, video));
  }

  function addManyToLibrary(videos: Video[]) {
    update((s) => ops.addVideos(s, videos));
  }

  async function addByInput(input: string) {
    const id = parseVideoId(input);
    if (!id) throw new Error("動画IDまたは YouTube URL を入力してください。");
    addToLibrary(await fetchVideoById(id));
  }

  async function addChannel(input: string): Promise<string> {
    const { title, videos } = await fetchChannelUploads(input, stateRef.current.unplayableIds);
    const existing = new Set(Object.keys(stateRef.current.videos));
    const fresh = videos.filter((video) => !existing.has(video.id));
    addManyToLibrary(videos);
    if (videos.length === 0) return `${title} に、埋め込める公開動画がありませんでした。`;
    if (fresh.length === 0) return `${title} の動画はすでにライブラリに入っています。`;
    return `${title} から ${fresh.length} 本をライブラリに入れました。`;
  }

  async function runSearch(query: string) {
    setSearchBusy(true);
    setSearchError(null);
    try {
      setSearchResults(await searchVideos(query, stateRef.current.unplayableIds));
      setSearched(true);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "検索に失敗しました");
    } finally {
      setSearchBusy(false);
    }
  }

  function addToPlaylist(videoId: string) {
    update((s) => ops.addToPlaylist(s, s.activePlaylistId, videoId));
  }

  function removeFromLibrary(videoId: string) {
    playback.stopIfCurrent(videoId);
    update((s) => ops.removeVideo(s, videoId));
  }

  function moveInPlaylist(index: number, direction: -1 | 1) {
    update((s) => ops.moveInPlaylist(s, s.activePlaylistId, index, direction));
  }

  function removeFromPlaylist(videoId: string) {
    playback.removeFromPlaylist(stateRef.current.activePlaylistId, videoId);
  }

  function movePlaylist(direction: -1 | 1) {
    update((s) => ops.movePlaylist(s, s.activePlaylistId, direction));
  }

  function createPlaylist() {
    const id = crypto.randomUUID();
    update((s) => ops.createPlaylist(s, id));
  }

  function renamePlaylist(name: string) {
    update((s) => ops.renamePlaylist(s, s.activePlaylistId, name));
  }

  function deletePlaylist() {
    playback.deletePlaylist(stateRef.current.activePlaylistId);
  }

  const libraryVideos = useMemo(() => Object.values(state.videos), [state.videos]);
  const playlistIds = useMemo(() => new Set(playlist?.videoIds ?? []), [playlist]);
  const libraryIds = useMemo(() => new Set(Object.keys(state.videos)), [state.videos]);
  const watch = useMemo(
    () => watchTabs(state, { source, browseYear, active: sessionActive, oneShot }),
    [state.playlists, state.activePlaylistId, source, browseYear, sessionActive, oneShot],
  );
  const playingPlaylistId = source?.kind === "playlist" ? watch.playingId : null;
  // 前へ・次へで進める先があるか（ミニ表示の操作バー用）。
  const canStep = queueIds(state, { source: displaySource(state, { source, browseYear }) }).length > 0;
  const sourceLabel = sessionActive && !oneShot ? sourceName(state, source) : null;

  return (
    <div className="app">
      {sync.status === "loading" ? (
        <p className="library-loading" role="status">
          サーバーのライブラリを読み込んでいます…
        </p>
      ) : null}
      {sync.status === "error" ? (
        <div className="library-loading library-load-error" role="alert">
          <p>サーバーのライブラリを読み込めませんでした。</p>
          <button type="button" className="btn-ghost" onClick={sync.retry}>
            再試行
          </button>
        </div>
      ) : null}
      <div hidden={sync.status !== "ready"}>
      <Topbar page={page} save={sync.save} />

      <main id="main" tabIndex={-1}>
      <BrowsePage
        active={page === "browse"}
        library={state}
        playingPlaylistId={playingPlaylistId}
        actions={{
          onPlay: playback.playFromYearCard,
          onPlaySearchResult: playback.playOnce,
          onOpenYearPlaylist: playback.playYearPlaylist,
          onOpenSavedPlaylist: playback.playSavedPlaylist,
          onYearQueue: playback.setBrowseYear,
        }}
      />

      <LibraryPage
        active={page === "library"}
        library={state}
        derived={{ libraryIds, libraryVideos, playlistIds }}
        search={{ results: searchResults, searched, error: searchError, busy: searchBusy }}
        actions={{
          onSelectPlaylist: (id) =>
            update((s) => (s.activePlaylistId === id ? s : { ...s, activePlaylistId: id })),
          onCreatePlaylist: createPlaylist,
          onMovePlaylist: movePlaylist,
          onRenamePlaylist: renamePlaylist,
          onDeletePlaylist: deletePlaylist,
          onMoveInPlaylist: moveInPlaylist,
          onRemoveFromPlaylist: removeFromPlaylist,
          onPlayFromPlaylist: playback.playFromPlaylist,
          onSearch: runSearch,
          onAddByInput: addByInput,
          onAddChannel: addChannel,
          onAddToLibrary: addToLibrary,
          onPlayLibraryVideo: playback.playOnce,
          onPlaySearchResult: playback.ingestAndPlayOnce,
          onAddToPlaylist: addToPlaylist,
          onRemoveFromLibrary: removeFromLibrary,
          onClearUnplayable: (videoId) => update((s) => ops.clearUnplayable(s, videoId)),
          onAddSongTag: (videoId, songId) => update((s) => ops.addSongTag(s, videoId, songId)),
          onRemoveSongTag: (videoId, songId) => update((s) => ops.removeSongTag(s, videoId, songId)),
        }}
      />

      <WatchPage
        active={page === "watch"}
        library={state}
        playlists={watch.tabs}
        activePlaylistId={watch.activeId}
        playingPlaylistId={watch.playingId}
        playerRef={playerRef}
        player={{
          video: currentVideo,
          sourceLabel,
          sessionActive: playback.view.sessionActive,
          canStep,
          autoplayBlocked: playback.view.autoplayBlocked,
          skipNotice: playback.view.skipNotice,
        }}
        actions={{
          onStart: () => playback.start(),
          onResume: playback.resume,
          onEnded: () => playback.advance("ended"),
          onError: playback.handlePlayerError,
          onPlaying: playback.onPlaying,
          onAutoplayBlocked: playback.onAutoplayBlocked,
          onSelectPlaylist: playback.selectWatchTab,
          onPlay: (id) => playback.start(id),
          onPrev: () => playback.advance("prev"),
          onNext: () => playback.advance("next"),
          onAutoplayNextChange: (value) =>
            update((s) => (s.autoplayNext === value ? s : { ...s, autoplayNext: value })),
          onPlayModeChange: playback.changeMode,
          onClose: playback.stop,
        }}
      />
      </main>
      </div>
    </div>
  );
}
