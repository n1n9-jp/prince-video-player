import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddPanel } from "./components/AddPanel";
import { LibraryPanel } from "./components/LibraryPanel";
import { PlayerStage, type PlayerHandle } from "./components/PlayerStage";
import { PlaylistPanel } from "./components/PlaylistPanel";
import { Topbar } from "./components/Topbar";
import { YearExplore } from "./components/YearExplore";
import { parseYearPlaylistId, yearPlaylistId } from "./catalog/yearIndex";
import { goToPage, pageFromHash, type Page } from "./page";
import { nextVideo, previousVideo, shuffledCopy, startVideo } from "./playback/nextVideo";
import * as ops from "./library/ops";
import { hydrateState } from "./storage/hydrate";
import { isStarterShaped } from "./storage/parse";
import { loadCanonicalLibrary, pullLibrary, pushLibrary } from "./storage/remoteStore";
import { activePlaylist, dropFromPlaylists, emptyState, type AppState, type PlayMode, type Playlist, type Video } from "./storage/types";
import { fetchChannelUploads, fetchVideoById, parseVideoId, searchVideos } from "./youtube/dataApi";
import { loadYoutubeApi } from "./youtube/iframePlayer";

function isEmbedBlocked(code: number): boolean {
  return code === 101 || code === 150;
}

function withCurrentVideo(s: AppState, videoId: string | null): AppState {
  return s.currentVideoId === videoId ? s : { ...s, currentVideoId: videoId };
}

export function App() {
  const [state, setState] = useState<AppState>(() => emptyState());
  const [shuffleOrder, setShuffleOrder] = useState<string[]>([]);
  const [sessionActive, setSessionActive] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [skipNotice, setSkipNotice] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<Video[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [searchBusy, setSearchBusy] = useState(false);
  const [page, setPage] = useState<Page>(pageFromHash);
  const [ready, setReady] = useState(false);
  const [yearQueue, setYearQueue] = useState<{ year: number; videoIds: string[] } | null>(null);
  const [usingYearQueue, setUsingYearQueue] = useState(true);

  const stateRef = useRef(state);
  const shuffleRef = useRef(shuffleOrder);
  const errorStreakRef = useRef(0);
  const oneShotRef = useRef(false);
  const yearQueueRef = useRef(yearQueue);
  const usingYearQueueRef = useRef(usingYearQueue);
  const playerRef = useRef<PlayerHandle>(null);
  const readyRef = useRef(false);
  stateRef.current = state;
  shuffleRef.current = shuffleOrder;
  yearQueueRef.current = yearQueue;
  usingYearQueueRef.current = usingYearQueue;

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

  function setYearMode(value: boolean) {
    usingYearQueueRef.current = value;
    setUsingYearQueue(value);
  }

  useEffect(() => {
    void loadYoutubeApi();
  }, []);

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (isStarterShaped(state)) return;
    const timer = window.setTimeout(() => {
      void pushLibrary(stateRef.current).then((result) => {
        if (result.ok || !result.kept) return;
        replace(hydrateState(result.kept));
      });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [ready, state]);

  useEffect(() => {
    if (!ready) return;
    function flush() {
      const current = stateRef.current;
      if (isStarterShaped(current)) return;
      void pushLibrary(current);
    }
    function onHide() {
      if (document.visibilityState === "hidden") flush();
    }
    window.addEventListener("pagehide", flush);
    window.addEventListener("hashchange", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("hashchange", flush);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [ready]);

  useEffect(() => {
    let cancelled = false;

    async function readServer() {
      const loaded = await loadCanonicalLibrary();
      if (cancelled) return;
      const next = loaded.state ? hydrateState(loaded.state) : hydrateState(emptyState());
      replace(next);
      readyRef.current = true;
      setReady(true);
    }

    async function refreshFromServer() {
      if (!readyRef.current) return;
      const current = stateRef.current;
      if (!isStarterShaped(current)) await pushLibrary(current);
      const remote = await pullLibrary();
      if (cancelled || !remote) return;
      replace(hydrateState(remote));
    }

    void readServer();
    const onFocus = () => {
      if (document.visibilityState === "hidden") return;
      void refreshFromServer();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);

  useEffect(() => {
    const list = activePlaylist(state);
    const first = list?.videoIds[0];
    if (state.currentVideoId || !first) return;
    update((s) => (s.currentVideoId ? s : { ...s, currentVideoId: first }));
  }, [state.currentVideoId, state.playlists, state.activePlaylistId]);

  const playlist = activePlaylist(state);
  const currentVideo = state.currentVideoId ? (state.videos[state.currentVideoId] ?? null) : null;

  function patchShuffle(order: string[]) {
    shuffleRef.current = order;
    setShuffleOrder(order);
  }

  function playbackInput(s: AppState) {
    const year = usingYearQueueRef.current ? yearQueueRef.current : null;
    const videoIds = (year ? year.videoIds : (activePlaylist(s)?.videoIds ?? [])).filter(
      (id) => !s.unplayableIds.includes(id),
    );
    return {
      mode: s.playMode,
      videoIds,
      currentVideoId: s.currentVideoId,
      watchCounts: s.watchCounts,
      shuffleOrder: shuffleRef.current,
    };
  }

  function start(videoId?: string, options?: { once?: boolean }) {
    oneShotRef.current = Boolean(options?.once);
    const s = stateRef.current;
    const input = playbackInput(s);
    const requested = videoId ?? s.currentVideoId;
    if (requested && s.videos[requested] && !input.videoIds.includes(requested)) {
      update((cur) => withCurrentVideo(cur, requested));
      setAutoplayBlocked(false);
      setSessionActive(true);
      playerRef.current?.loadAndPlay(requested);
      return;
    }
    const current = requested && input.videoIds.includes(requested) ? requested : null;
    const order = s.playMode === "shuffle" ? shuffledCopy(input.videoIds) : shuffleRef.current;
    const result = startVideo({
      ...input,
      currentVideoId: current,
      shuffleOrder: order,
    });
    patchShuffle(result.shuffleOrder);
    update((cur) => withCurrentVideo(cur, result.videoId));
    setAutoplayBlocked(false);
    setSessionActive(Boolean(result.videoId));
    if (result.videoId) playerRef.current?.loadAndPlay(result.videoId);
  }

  function ingestAndPlay(video: Video) {
    update((s) => ops.addToPlaylist(ops.addVideo(s, video), s.activePlaylistId, video.id));
    setYearMode(false);
    goToPage("watch");
    start(video.id);
  }

  function advance(kind: "next" | "prev" | "ended" | "error") {
    const s = stateRef.current;
    if (kind === "next" || kind === "prev") oneShotRef.current = false;
    if (oneShotRef.current && (kind === "ended" || kind === "error")) {
      oneShotRef.current = false;
      const id = s.currentVideoId;
      if (kind === "ended" && id) update((cur) => ops.incrementWatch(cur, id));
      setSessionActive(false);
      return;
    }
    const queue = playbackInput(s);
    if (queue.videoIds.length === 0) {
      setSessionActive(false);
      return;
    }
    if (kind === "ended") errorStreakRef.current = 0;
    if (kind === "error") {
      errorStreakRef.current += 1;
      if (errorStreakRef.current >= queue.videoIds.length) {
        setSessionActive(false);
        return;
      }
    }
    const watchedId = kind === "ended" ? s.currentVideoId : null;
    const counted = watchedId ? ops.incrementWatch(s, watchedId) : s;
    if (kind === "ended" && !s.autoplayNext) {
      update(() => counted);
      setSessionActive(false);
      return;
    }
    const input = { ...queue, watchCounts: counted.watchCounts };
    const result = kind === "prev" ? previousVideo(input) : nextVideo(input);
    patchShuffle(result.shuffleOrder);
    update(() => withCurrentVideo(counted, result.videoId));
    if (!result.videoId) setSessionActive(false);
    else playerRef.current?.loadAndPlay(result.videoId);
  }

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
    goToPage("library");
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
    if (stateRef.current.currentVideoId === videoId) setSessionActive(false);
    update((s) => ops.removeVideo(s, videoId));
  }

  function moveInPlaylist(index: number, direction: -1 | 1) {
    update((s) => ops.moveInPlaylist(s, s.activePlaylistId, index, direction));
  }

  function removeFromPlaylist(videoId: string) {
    if (stateRef.current.currentVideoId === videoId) setSessionActive(false);
    update((s) => ops.removeFromPlaylist(s, s.activePlaylistId, videoId));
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
    update((s) => ops.deletePlaylist(s, s.activePlaylistId));
    setSessionActive(false);
  }

  function changeMode(mode: PlayMode) {
    const input = playbackInput(stateRef.current);
    if (mode === "shuffle") patchShuffle(shuffledCopy(input.videoIds));
    update((s) => (s.playMode === mode ? s : { ...s, playMode: mode }));
  }

  const libraryVideos = useMemo(() => Object.values(state.videos), [state.videos]);
  const playlistIds = useMemo(() => new Set(playlist?.videoIds ?? []), [playlist]);
  const yearPlaylist: Playlist | null = yearQueue
    ? { id: yearPlaylistId(yearQueue.year), name: `${yearQueue.year}年`, videoIds: yearQueue.videoIds }
    : null;
  const watchPlaylists = yearPlaylist ? [yearPlaylist, ...state.playlists] : state.playlists;
  const watchActiveId = usingYearQueue && yearPlaylist ? yearPlaylist.id : state.activePlaylistId;

  const handleYearQueue = useCallback((queue: { year: number; videoIds: string[] } | null) => {
    yearQueueRef.current = queue;
    setYearQueue(queue);
  }, []);

  function preferYearQueue() {
    setYearMode(true);
  }

  function playFromYearCard(video: Video) {
    setYearMode(true);
    start(video.id);
    goToPage("watch");
  }

  function playYearPlaylist(year: number, videoIds: string[]) {
    const queue = { year, videoIds };
    yearQueueRef.current = queue;
    setYearQueue(queue);
    setYearMode(true);
    const first = videoIds[0];
    goToPage("watch");
    start(first);
  }

  function playSavedPlaylist(id: string) {
    setYearMode(false);
    const next = update((s) => (s.activePlaylistId === id ? s : { ...s, activePlaylistId: id }));
    const list = next.playlists.find((playlist) => playlist.id === id);
    const first = list?.videoIds.find((videoId) => next.videos[videoId] && !next.unplayableIds.includes(videoId));
    if (!first) return;
    goToPage("watch");
    start(first);
  }

  function selectWatchPlaylist(id: string) {
    if (parseYearPlaylistId(id) != null) {
      setYearMode(true);
      return;
    }
    setYearMode(false);
    update((s) => (s.activePlaylistId === id ? s : { ...s, activePlaylistId: id }));
  }

  return (
    <div className="app">
      {!ready ? (
        <p className="library-loading" role="status">
          サーバーのライブラリを読み込んでいます…
        </p>
      ) : null}
      <div hidden={!ready}>
      <Topbar page={page} />

      <div className="browse-page" hidden={page !== "browse"}>
        <YearExplore
          videos={state.videos}
          videoTags={state.videoTags}
          unplayableIds={state.unplayableIds}
          watchCounts={state.watchCounts}
          savedPlaylists={state.playlists}
          activePlaylistId={watchActiveId}
          onPlay={playFromYearCard}
          onOpenYearPlaylist={playYearPlaylist}
          onOpenSavedPlaylist={playSavedPlaylist}
          onYearQueue={handleYearQueue}
          onSelectYear={preferYearQueue}
        />
      </div>

      <div className="watch-page" hidden={page !== "watch"}>
        {page === "watch" ? (
        <PlayerStage
          ref={playerRef}
          video={currentVideo}
          tagging={state.currentVideoId ? state.videoTags[state.currentVideoId] : undefined}
          sessionActive={sessionActive}
          autoplayBlocked={autoplayBlocked}
          skipNotice={skipNotice}
          emptyHint="一覧で動画を選ぶと、ここで再生できます。"
          onStart={() => start()}
          onEnded={() => advance("ended")}
          onError={(code) => {
            if (code === 153) return;
            if (oneShotRef.current) {
              oneShotRef.current = false;
              if (isEmbedBlocked(code)) setSkipNotice("この動画は埋め込みできません。");
              setSessionActive(false);
              return;
            }
            const s = stateRef.current;
            const id = s.currentVideoId;
            const ids = playbackInput(s).videoIds;
            const inList = Boolean(id && ids.includes(id));
            if (!inList) {
              if (isEmbedBlocked(code)) {
                setSkipNotice("この動画は埋め込みできません。");
              }
              setSessionActive(false);
              return;
            }
            if (isEmbedBlocked(code) && id && usingYearQueueRef.current) {
              update((cur) =>
                cur.unplayableIds.includes(id) ? cur : { ...cur, unplayableIds: [...cur.unplayableIds, id] },
              );
              setSkipNotice("この動画は埋め込みできません。");
              errorStreakRef.current = 0;
              advance("error");
              return;
            }
            if (isEmbedBlocked(code) && id) {
              const current = activePlaylist(s);
              const index = current?.videoIds.indexOf(id) ?? -1;
              const dropped = dropFromPlaylists(s, id);
              const remaining = activePlaylist(dropped)?.videoIds ?? [];
              const nextId = index >= 0 ? (remaining[index] ?? remaining[0] ?? null) : (remaining[0] ?? null);
              update(() => ({ ...dropped, currentVideoId: nextId }));
              patchShuffle(shuffleRef.current.filter((videoId) => videoId !== id));
              setSkipNotice("埋め込みできない動画をプレイリストから削除しました。");
              errorStreakRef.current = 0;
              if (nextId) playerRef.current?.loadAndPlay(nextId);
              else setSessionActive(false);
              return;
            }
            advance("error");
          }}
          onPlaying={() => {
            setAutoplayBlocked(false);
            setSkipNotice(null);
          }}
          onAutoplayBlocked={() => setAutoplayBlocked(true)}
        />
        ) : null}
        <PlaylistPanel
          variant="watch"
          playlists={watchPlaylists}
          activePlaylistId={watchActiveId}
          videos={state.videos}
          watchCounts={state.watchCounts}
          currentVideoId={state.currentVideoId}
          autoplayNext={state.autoplayNext}
          playMode={state.playMode}
          onSelectPlaylist={selectWatchPlaylist}
          onPlay={(id) => start(id)}
          onPrev={() => advance("prev")}
          onNext={() => advance("next")}
          onAutoplayNextChange={(value) =>
            update((s) => (s.autoplayNext === value ? s : { ...s, autoplayNext: value }))
          }
          onPlayModeChange={changeMode}
        />
      </div>

      <div className="library-page" hidden={page !== "library"}>
        <PlaylistPanel
          variant="edit"
          playlists={state.playlists}
          activePlaylistId={state.activePlaylistId}
          videos={state.videos}
          watchCounts={state.watchCounts}
          currentVideoId={state.currentVideoId}
          onSelectPlaylist={(id) =>
            update((s) => (s.activePlaylistId === id ? s : { ...s, activePlaylistId: id }))
          }
          onCreatePlaylist={createPlaylist}
          onMovePlaylist={movePlaylist}
          onRenamePlaylist={renamePlaylist}
          onDeletePlaylist={deletePlaylist}
          onMove={moveInPlaylist}
          onRemove={removeFromPlaylist}
          onPlay={(id) => {
            setYearMode(false);
            goToPage("watch");
            start(id);
          }}
        />
        <AddPanel
          libraryIds={new Set(Object.keys(state.videos))}
          results={searchResults}
          searched={searched}
          searchError={searchError}
          searchBusy={searchBusy}
          onSearch={runSearch}
          onAddByInput={addByInput}
          onAddChannel={addChannel}
          onAddToLibrary={addToLibrary}
          onPlay={ingestAndPlay}
        />
        <LibraryPanel
          videos={libraryVideos}
          playlistIds={playlistIds}
          unplayableIds={state.unplayableIds}
          watchCounts={state.watchCounts}
          videoTags={state.videoTags}
          onPlay={ingestAndPlay}
          onAddToPlaylist={addToPlaylist}
          onRemoveFromLibrary={removeFromLibrary}
          onAddSongTag={(videoId, songId) => update((s) => ops.addSongTag(s, videoId, songId))}
          onRemoveSongTag={(videoId, songId) => update((s) => ops.removeSongTag(s, videoId, songId))}
        />
      </div>
      </div>
    </div>
  );
}
