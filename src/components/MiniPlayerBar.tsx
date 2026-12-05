import { useEffect, useRef } from "react";
import type { Video } from "../storage/types";

type Props = {
  video: Video | null;
  /** 再生中のキューの名前（「1984年」やプレイリスト名）。1本だけの再生では null。 */
  sourceLabel?: string | null;
  autoplayBlocked: boolean;
  /** 「前へ」「次へ」で進める先があるか。false なら2つとも押せない。 */
  canStep: boolean;
  onOpenWatch: () => void;
  onResume: () => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
};

/** バーのボタンが消えたあと、フォーカスをページの先頭（<main>）へ渡す。スクロールはしない。 */
function focusMain() {
  document.getElementById("main")?.focus({ preventScroll: true });
}

/** ミニ表示のプレーヤーの下に置く操作バー。プレーヤーの枠には重ねない。 */
export function MiniPlayerBar({
  video,
  sourceLabel = null,
  autoplayBlocked,
  canStep,
  onOpenWatch,
  onResume,
  onPrev,
  onNext,
  onClose,
}: Props) {
  const titleRef = useRef<HTMLButtonElement>(null);
  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const title = video?.title ?? "再生ページへ";

  // 「前へ」「次へ」にフォーカスがあるまま押せなくなると、フォーカスが body へ落ちる。同じバーの題名ボタンへ移す。
  useEffect(() => {
    if (canStep) return;
    const focused = document.activeElement;
    if (focused && (focused === prevRef.current || focused === nextRef.current)) {
      titleRef.current?.focus({ preventScroll: true });
    }
  }, [canStep]);

  // 「再開」は押すと消えるので、同じバーの題名ボタンへフォーカスを移す。
  function resume() {
    onResume();
    titleRef.current?.focus({ preventScroll: true });
  }

  // 題名ボタンは再生ページへ移ると消える。移った先のページの先頭へフォーカスを渡す。
  function openWatch() {
    onOpenWatch();
    focusMain();
  }

  // 「閉じる」でバーごと消える。
  function close() {
    onClose();
    focusMain();
  }

  return (
    <div className="mini-bar" role="region" aria-label="ミニプレーヤー">
      <button
        ref={titleRef}
        type="button"
        className="mini-title"
        onClick={openWatch}
        title={`${sourceLabel ? `${sourceLabel} · ` : ""}${title}（再生ページへ）`}
      >
        {sourceLabel ? <span className="mini-source">{sourceLabel}</span> : null}
        <span className="mini-name">{title}</span>
      </button>
      {autoplayBlocked ? (
        <button type="button" className="btn-ghost mini-resume" onClick={resume}>
          再開
        </button>
      ) : null}
      <button ref={prevRef} type="button" className="btn-ghost" onClick={onPrev} disabled={!canStep}>
        前へ
      </button>
      <button ref={nextRef} type="button" className="btn-ghost" onClick={onNext} disabled={!canStep}>
        次へ
      </button>
      <button type="button" className="btn-ghost" onClick={close}>
        閉じる
      </button>
    </div>
  );
}
