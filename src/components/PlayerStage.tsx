import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import type { VideoTagging } from "../catalog/types";
import { createPlayer, loadYoutubeApi } from "../youtube/iframePlayer";
import type { Video } from "../storage/types";
import { MiniPlayerBar } from "./MiniPlayerBar";
import { TagRow } from "./TagRow";

export type PlayerHandle = {
  play: () => void;
  loadAndPlay: (id: string) => void;
  /** 一時停止し、保留中の再生指示も取り消す（タブを隠しても再開しない）。 */
  pause: () => void;
};

/**
 * プレーヤーの表示。
 * - full: 再生ページの通常の位置。
 * - mini: 他のページで、画面の隅に固定した小さな枠。
 * - idle: 他のページで、再生セッションがないとき。表示しない。
 * どの表示でも iframe の DOM 上の位置は変えない（変えると再読み込みされ、再生位置が 0 に戻る）。
 */
export type PlayerDisplay = "full" | "mini" | "idle";

type Props = {
  display: PlayerDisplay;
  video: Video | null;
  /** ミニ表示の操作バーに出す、再生中のキューの名前。 */
  sourceLabel?: string | null;
  tagging?: VideoTagging;
  sessionActive: boolean;
  /** ミニ表示の「前へ」「次へ」を押せるか（進める先があるか）。 */
  canStep: boolean;
  autoplayBlocked: boolean;
  skipNotice: string | null;
  emptyHint: string;
  onStart: () => void;
  /** 自動再生がブロックされた後の「再開」。いまのセッションをそのまま続ける。 */
  onResume: () => void;
  onEnded: () => void;
  onError: (code: number) => void;
  onPlaying: () => void;
  onAutoplayBlocked: () => void;
  onOpenWatch: () => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
};

export const PlayerStage = forwardRef<PlayerHandle, Props>(function PlayerStage(
  {
    display,
    video,
    sourceLabel = null,
    tagging,
    sessionActive,
    canStep,
    autoplayBlocked,
    skipNotice,
    emptyHint,
    onStart,
    onResume,
    onEnded,
    onError,
    onPlaying,
    onAutoplayBlocked,
    onOpenWatch,
    onPrev,
    onNext,
    onClose,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YT.Player | null>(null);
  /**
   * 表示されていない（idle）か、プレーヤーの準備ができていないあいだに届いた再生の指示。
   * id が null なら、そのときの動画を再生する。自動再生はプレーヤーが見えている状態で始めるため、
   * 表示されてから実行する。
   */
  const pendingRef = useRef<{ id: string | null } | null>(null);
  const [playerReady, setPlayerReady] = useState(false);
  const videoId = video?.id ?? null;
  const videoIdRef = useRef(videoId);
  videoIdRef.current = videoId;
  const displayRef = useRef(display);
  displayRef.current = display;
  // プレーヤーは、初めて表示されるまで作らない（「さがす」を開いただけで埋め込みを読み込まない）。
  const [everShown, setEverShown] = useState(display !== "idle");
  if (display !== "idle" && !everShown) setEverShown(true);
  // 一度作ったプレーヤーは、動画が未選択（null）になっても保つ（作り直すと再生位置も読み込みも失う）。
  // 次の動画が入ったら、下の effect が cueVideoById で読み込む。
  const [everHadVideo, setEverHadVideo] = useState(false);
  if (videoId && everShown && !everHadVideo) setEverHadVideo(true);
  const canCreate = everHadVideo;

  const handlersRef = useRef({ onEnded, onError, onPlaying, onAutoplayBlocked });
  handlersRef.current = { onEnded, onError, onPlaying, onAutoplayBlocked };
  const sessionActiveRef = useRef(sessionActive);
  sessionActiveRef.current = sessionActive;
  const wantPlayRef = useRef(false);

  useEffect(() => {
    void loadYoutubeApi();
  }, []);

  useEffect(() => {
    if (!canCreate) return;
    let cancelled = false;
    let localPlayer: YT.Player | null = null;
    const initialId = videoId;
    if (!initialId) return;

    void loadYoutubeApi().then(() => {
      if (cancelled || !hostRef.current) return;
      localPlayer = createPlayer(hostRef.current, initialId, {
        onReady: () => {
          if (cancelled) return;
          playerRef.current = localPlayer;
          setPlayerReady(true);
          if (!pendingRef.current && sessionActiveRef.current) pendingRef.current = { id: null };
          if (displayRef.current === "idle" || !localPlayer) return;
          const pending = pendingRef.current;
          pendingRef.current = null;
          if (pending) runPlay(localPlayer, pending.id ?? videoIdRef.current ?? initialId);
        },
        onPlaying: () => {
          wantPlayRef.current = true;
          handlersRef.current.onPlaying();
        },
        onPaused: () => {
          if (document.visibilityState === "visible") {
            window.setTimeout(() => {
              if (document.visibilityState === "visible") wantPlayRef.current = false;
            }, 0);
            return;
          }
          if (!sessionActiveRef.current || !wantPlayRef.current) return;
          localPlayer?.playVideo();
        },
        onEnded: () => handlersRef.current.onEnded(),
        onError: (code) => handlersRef.current.onError(code),
        onAutoplayBlocked: () => handlersRef.current.onAutoplayBlocked(),
      });
      playerRef.current = localPlayer;
    });

    return () => {
      cancelled = true;
      setPlayerReady(false);
      localPlayer?.destroy();
      playerRef.current = null;
    };
  }, [canCreate]);

  useEffect(() => {
    if (!playerReady || !playerRef.current || !videoId) return;
    const current = playerRef.current.getVideoData?.()?.video_id;
    if (current === videoId) return;
    if (!sessionActive) playerRef.current.cueVideoById(videoId);
  }, [videoId, playerReady, sessionActive]);

  useEffect(() => {
    function keepPlaying() {
      if (document.visibilityState !== "hidden" || !sessionActiveRef.current || !wantPlayRef.current) return;
      if (displayRef.current === "idle") return;
      const player = playerRef.current;
      if (!player) return;
      const playerState = player.getPlayerState?.();
      if (playerState === YT.PlayerState.PAUSED || playerState === YT.PlayerState.CUED) player.playVideo();
    }
    document.addEventListener("visibilitychange", keepPlaying);
    window.addEventListener("pagehide", keepPlaying);
    return () => {
      document.removeEventListener("visibilitychange", keepPlaying);
      window.removeEventListener("pagehide", keepPlaying);
    };
  }, [playerReady]);

  // 表示されたら、保留していた再生の指示を実行する（DOM の反映後なので、枠はもう見えている）。
  useEffect(() => {
    if (display === "idle" || !playerReady) return;
    const player = playerRef.current;
    const pending = pendingRef.current;
    if (!player || !pending) return;
    const targetId = pending.id ?? videoIdRef.current;
    if (!targetId) return;
    pendingRef.current = null;
    runPlay(player, targetId);
  }, [display, playerReady]);

  // 隠す前に止める（display: none にしても再生は止まらず、見えないまま音が鳴り続ける）。
  useLayoutEffect(() => {
    if (display !== "idle") return;
    pausePlayer();
  }, [display]);

  function runPlay(player: YT.Player, targetId: string) {
    wantPlayRef.current = true;
    const current = player.getVideoData?.()?.video_id;
    if (current === targetId) player.playVideo();
    else player.loadVideoById(targetId);
  }

  function playNow(id?: string) {
    wantPlayRef.current = true;
    const player = playerRef.current;
    const targetId = id ?? videoId;
    if (!player || !playerReady || !targetId || displayRef.current === "idle") {
      pendingRef.current = { id: id ?? null };
      return;
    }
    pendingRef.current = null;
    runPlay(player, targetId);
  }

  function pausePlayer() {
    wantPlayRef.current = false;
    const player = playerRef.current;
    if (!player) return;
    const playerState = player.getPlayerState?.();
    if (playerState === YT.PlayerState.PLAYING || playerState === YT.PlayerState.BUFFERING) player.pauseVideo();
  }

  function pauseNow() {
    pendingRef.current = null;
    pausePlayer();
  }

  useImperativeHandle(ref, () => ({
    play() {
      playNow();
    },
    loadAndPlay(id: string) {
      playNow(id);
    },
    pause() {
      pauseNow();
    },
  }));

  const showOverlay = display !== "mini" && (!sessionActive || autoplayBlocked || !video);

  // 再生指示は、セッション側（onStart / onResume → フックの run → loadAndPlay）の1回だけにする。
  // ここでも playNow() を呼ぶと、1回の操作でプレーヤーへ2回送ってしまう。
  function handleStart() {
    if (sessionActive && autoplayBlocked) onResume();
    else onStart();
  }

  return (
    <section className={`stage-player is-${display}`}>
      <div className="player-frame">
        <div className="player-host" ref={hostRef} />
        {showOverlay && (
          <div className="player-overlay">
            {video ? (
              <>
                <img src={video.thumbnailUrl} alt="" className="player-poster" />
                <button type="button" className="yt-play" onClick={handleStart}>
                  <span className="yt-play-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="28" height="28">
                      <path fill="currentColor" d="M8 5.1v13.8L20 12z" />
                    </svg>
                  </span>
                  {autoplayBlocked ? "再開" : "再生"}
                </button>
              </>
            ) : (
              <p className="player-empty">{emptyHint}</p>
            )}
          </div>
        )}
      </div>
      {display === "mini" ? (
        <MiniPlayerBar
          video={video}
          sourceLabel={sourceLabel}
          autoplayBlocked={autoplayBlocked}
          canStep={canStep}
          onOpenWatch={onOpenWatch}
          onResume={handleStart}
          onPrev={onPrev}
          onNext={onNext}
          onClose={onClose}
        />
      ) : null}
      <div className="video-below">
        {video ? (
          <>
            <h1 className="video-title">
              <a href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noreferrer noopener">
                {video.title}
              </a>
            </h1>
            <TagRow tagging={tagging} />
            <div className="video-owner">
              <div className="channel-avatar" aria-hidden="true">
                {video.channelTitle.slice(0, 1).toUpperCase()}
              </div>
              <div>
                <p className="channel-name">{video.channelTitle}</p>
                <p className="channel-sub">PrinceTube</p>
              </div>
            </div>
          </>
        ) : (
          <h1 className="video-title muted">再生する動画を選んでください</h1>
        )}
        {skipNotice && <p className="skip-notice">{skipNotice}</p>}
      </div>
    </section>
  );
});
