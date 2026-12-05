import { useEffect, useRef, useState } from "react";
import type { YearBar } from "../catalog/yearIndex";

type PlotModule = typeof import("./yearBarsPlot");

// Plot（と d3）を含む yearBarsPlot は、棒グラフを描くときに初めて読み込む。
// 失敗したら次の要求でやり直せるよう、キャッシュを捨てる。
let plotPromise: Promise<PlotModule> | undefined;

function loadPlot(): Promise<PlotModule> {
  plotPromise ??= import("./yearBarsPlot").catch((error: unknown) => {
    plotPromise = undefined;
    throw error;
  });
  return plotPromise;
}

function token(node: HTMLElement, name: string, fallback: string): string {
  const value = getComputedStyle(node).getPropertyValue(name).trim();
  return value || fallback;
}

export function YearBars({
  rows,
  selectedYear,
  onSelectYear,
}: {
  rows: YearBar[];
  selectedYear: number | null;
  onSelectYear: (year: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onSelectYearRef = useRef(onSelectYear);
  onSelectYearRef.current = onSelectYear;
  const [plotModule, setPlotModule] = useState<PlotModule | null>(null);
  const [failed, setFailed] = useState(false);
  // 「再読み込み」を押すたびに増やし、置き場所の表示を待つ読み込みをやり直す。
  const [attempt, setAttempt] = useState(0);

  // 「さがす」ページは非表示のまま常にマウントされている。再生・編集ページを直接開いたときに
  // 読み込まないよう、置き場所が実際に表示された（display:none でなくなった）ときに初めて読み込む。
  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    let cancelled = false;
    let observer: IntersectionObserver | undefined;

    function load() {
      observer?.disconnect();
      loadPlot().then(
        (module) => {
          if (!cancelled) setPlotModule(module);
        },
        () => {
          if (!cancelled) setFailed(true);
        },
      );
    }

    if (typeof IntersectionObserver === "undefined") {
      load();
    } else {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) load();
        },
        { rootMargin: "200px" },
      );
      observer.observe(node);
    }
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [attempt]);

  useEffect(() => {
    const root = containerRef.current;
    if (!root || !plotModule) return;
    const { createYearBarsPlot } = plotModule;

    let plot: ReturnType<typeof createYearBarsPlot> | undefined;
    let focused: YearBar | null = null;

    function draw() {
      const node = containerRef.current;
      if (!node) return;
      plot?.remove();
      plot = undefined;
      const width = node.clientWidth;
      if (width < 40 || rows.length === 0) return;

      plot = createYearBarsPlot({
        rows,
        selectedYear,
        width,
        gold: token(node, "--gold", "oklch(79% 0.11 86)"),
        plum: token(node, "--plum", "oklch(36% 0.11 318)"),
        ink: token(node, "--ink", "oklch(95% 0.025 92)"),
        line: token(node, "--line", "oklch(32% 0.06 318)"),
        raised: token(node, "--raised", "oklch(20% 0.065 318)"),
      });

      plot.addEventListener("input", () => {
        const value = plot?.value as YearBar | null | undefined;
        focused = value && typeof value.year === "number" ? value : null;
      });
      plot.addEventListener("click", () => {
        const value = (plot?.value as YearBar | null | undefined) ?? focused;
        if (value && typeof value.year === "number") onSelectYearRef.current(value.year);
      });
      node.append(plot);
    }

    draw();
    const observer = new ResizeObserver(() => draw());
    observer.observe(root);
    return () => {
      observer.disconnect();
      plot?.remove();
    };
  }, [plotModule, rows, selectedYear]);

  if (failed) {
    return (
      <div className="year-explore-plot year-explore-plot-error">
        <p role="alert">年のグラフを読み込めませんでした。</p>
        <button
          type="button"
          className="btn-ghost"
          onClick={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        >
          再読み込み
        </button>
      </div>
    );
  }
  return <div ref={containerRef} className="year-explore-plot" role="img" aria-label="発表年ごとの再生可能曲数" />;
}
