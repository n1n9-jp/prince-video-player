import { useEffect, useRef } from "react";
import * as Plot from "@observablehq/plot";
import type { YearBar } from "../catalog/yearIndex";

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

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    let plot: ReturnType<typeof Plot.plot> | undefined;
    let focused: YearBar | null = null;

    function draw() {
      const node = containerRef.current;
      if (!node) return;
      plot?.remove();
      plot = undefined;
      const width = node.clientWidth;
      if (width < 40 || rows.length === 0) return;

      const gold = token(node, "--gold", "oklch(79% 0.11 86)");
      const plum = token(node, "--plum", "oklch(36% 0.11 318)");
      const ink = token(node, "--ink", "oklch(95% 0.025 92)");
      const line = token(node, "--line", "oklch(32% 0.06 318)");
      const raised = token(node, "--raised", "oklch(20% 0.065 318)");
      const years = rows.map((row) => row.year);
      const labeled = new Set(years.filter((year) => year % 5 === 0));
      const first = years[0];
      const last = years[years.length - 1];
      if (first != null) labeled.add(first);
      if (last != null) labeled.add(last);

      plot = Plot.plot({
        width,
        height: 176,
        marginTop: 10,
        marginRight: 8,
        marginBottom: 36,
        marginLeft: 28,
        style: {
          background: "transparent",
          color: ink,
          fontSize: "10px",
          overflow: "visible",
          cursor: "pointer",
        },
        x: {
          type: "band",
          label: null,
          tickRotate: -45,
          tickSize: 3,
          tickFormat: (year: number) => (labeled.has(year) ? String(year) : ""),
        },
        y: {
          label: null,
          grid: true,
          tickSize: 0,
          ticks: 4,
        },
        marks: [
          Plot.ruleY([0], { stroke: line }),
          Plot.barY(rows, {
            x: "year",
            y: "count",
            fill: (d: YearBar) => (d.year === selectedYear ? gold : plum),
            rx: 1,
            insetLeft: 0.5,
            insetRight: 0.5,
          }),
          Plot.tip(
            rows,
            Plot.pointerX({
              x: "year",
              y: "count",
              title: (d: YearBar) => `${d.year} · ${d.count}曲`,
              fill: raised,
              stroke: line,
            }),
          ),
        ],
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
  }, [rows, selectedYear]);

  return <div ref={containerRef} className="year-explore-plot" role="img" aria-label="発表年ごとの再生可能曲数" />;
}
