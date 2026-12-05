import type { Video } from "../storage/types";

type Props = {
  video: Video | null;
  autoplayBlocked: boolean;
  onOpenWatch: () => void;
  onResume: () => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
};

/** ミニ表示のプレーヤーの下に置く操作バー。プレーヤーの枠には重ねない。 */
export function MiniPlayerBar({ video, autoplayBlocked, onOpenWatch, onResume, onPrev, onNext, onClose }: Props) {
  const title = video?.title ?? "再生ページへ";
  return (
    <div className="mini-bar" role="region" aria-label="ミニプレーヤー">
      <button type="button" className="mini-title" onClick={onOpenWatch} title={`${title}（再生ページへ）`}>
        {title}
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
