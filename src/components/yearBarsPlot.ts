// 棒グラフの描画本体。@observablehq/plot は、必要な部品だけを名前付きで取り込む
// （名前空間ごと動的 import すると tree-shaking が効かず、チャンクが倍近くになる）。
import { barY, plot, pointerX, ruleY, tip } from "@observablehq/plot";
import type { YearBar } from "../catalog/yearIndex";

export type YearBarsPlotOptions = {
  rows: YearBar[];
  selectedYear: number | null;
  width: number;
  gold: string;
  plum: string;
  ink: string;
  line: string;
  raised: string;
};

export function createYearBarsPlot(options: YearBarsPlotOptions) {
  const { rows, selectedYear, width, gold, plum, ink, line, raised } = options;
  const years = rows.map((row) => row.year);
  const labeled = new Set(years.filter((year) => year % 5 === 0));
  const first = years[0];
  const last = years[years.length - 1];
  if (first != null) labeled.add(first);
  if (last != null) labeled.add(last);

  return plot({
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
      ruleY([0], { stroke: line }),
      barY(rows, {
        x: "year",
        y: "count",
        fill: (d: YearBar) => (d.year === selectedYear ? gold : plum),
        rx: 1,
        insetLeft: 0.5,
        insetRight: 0.5,
      }),
      tip(
        rows,
        pointerX({
          x: "year",
          y: "count",
          title: (d: YearBar) => `${d.year} · ${d.count}曲`,
          fill: raised,
          stroke: line,
        }),
      ),
    ],
  });
}
