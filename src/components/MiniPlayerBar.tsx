import type { Video } from "../storage/types";

type Props = {
  video: Video | null;
  /** 再生中のキューの名前（「1984年」やプレイリスト名）。1本だけの再生では null。 */
  sourceLabel?: string | null;
  autoplayBlocked: boolean;
  onOpenWatch: () => void;
  onResume: () => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
};

/** ミニ表示のプレーヤーの下に置く操作バー。プレーヤーの枠には重ねない。 */
export function MiniPlayerBar({ video, sourceLabel = null, autoplayBlocked, onOpenWatch, onResume, onPrev, onNext, onClose }: Props) {
  const title = video?.title ?? "再生ページへ";
  return (
    <div className="mini-bar" role="region" aria-label="ミニプレーヤー">
      <button
        type="button"
        className="mini-title"
        onClick={onOpenWatch}
        title={`${sourceLabel ? `${sourceLabel} · ` : ""}${title}（再生ページへ）`}
      >
        {sourceLabel ? <span className="mini-source">{sourceLabel}</span> : null}
        <span className="mini-name">{title}</span>
      </button>
      {autoplayBlocked ? (
        <button type="button" className="btn-ghost mini-resume" onClick={onResume}>
          再開
        </button>
      ) : null}
      <button type="button" className="btn-ghost" onClick={onPrev}>
        前へ
      </button>
      <button type="button" className="btn-ghost" onClick={onNext}>
        次へ
      </button>
      <button type="button" className="btn-ghost" onClick={onClose}>
        閉じる
      </button>
    </div>
  );
}
