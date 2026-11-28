import { useState } from "react";
import type { MouseEvent } from "react";

export type UsagePoint = { start: string; count: number; total: number };
export type UsageTimeline = {
  granularity: "day" | "week" | "month";
  points: UsagePoint[];
};

const WIDTH = 300;
const HEIGHT = 92;
const PAD_TOP = 8;
const PAD_BOTTOM = 4;

const PERIOD_NAMES = { day: "day", week: "week", month: "month" } as const;

/** How many future periods the expected-growth line covers. */
const FORECAST_PERIODS = 3;
/** How many recent periods set the expected pace. */
const FORECAST_BASIS = 4;

type ChartPoint = UsagePoint & { expected: boolean };

function addPeriod(start: string, granularity: UsageTimeline["granularity"]) {
  const date = new Date(`${start}T00:00:00`);
  if (granularity === "month") date.setMonth(date.getMonth() + 1);
  else date.setDate(date.getDate() + (granularity === "week" ? 7 : 1));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Extend the history with a few periods at the recent average pace. */
function withForecast(timeline: UsageTimeline): ChartPoint[] {
  const actual = timeline.points.map((point) => ({ ...point, expected: false }));
  const recent = timeline.points.slice(-FORECAST_BASIS);
  let pace = recent.reduce((sum, point) => sum + point.count, 0) / recent.length;
  if (pace <= 0) {
    const last = timeline.points[timeline.points.length - 1];
    pace = last.total / timeline.points.length;
  }
  const forecast: ChartPoint[] = [];
  let previous = timeline.points[timeline.points.length - 1];
  for (let step = 1; step <= FORECAST_PERIODS; step += 1) {
    const total = Math.round(previous.total + pace);
    const point = {
      start: addPeriod(previous.start, timeline.granularity),
      count: total - previous.total,
      total,
      expected: true,
    };
    forecast.push(point);
    previous = point;
  }
  return [...actual, ...forecast];
}

function formatPeriod(start: string, granularity: UsageTimeline["granularity"]) {
  const date = new Date(`${start}T00:00:00`);
  if (granularity === "month") {
    return date.toLocaleDateString(undefined, { month: "short", year: "numeric" });
  }
  const label = date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return granularity === "week" ? `Week of ${label}` : label;
}

function shortLabel(start: string, granularity: UsageTimeline["granularity"]) {
  const date = new Date(`${start}T00:00:00`);
  return granularity === "month"
    ? date.toLocaleDateString(undefined, { month: "short", year: "2-digit" })
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** A cumulative area chart of analyzed papers, with a hover tooltip. */
export function UsageChart({ timeline }: { timeline: UsageTimeline }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const { granularity } = timeline;
  if (timeline.points.length < 2) return null;

  const points = withForecast(timeline);
  const lastActual = timeline.points.length - 1;
  const maxTotal = Math.max(...points.map((point) => point.total), 1);
  const x = (index: number) => (index / (points.length - 1)) * WIDTH;
  const y = (total: number) =>
    PAD_TOP + (1 - total / maxTotal) * (HEIGHT - PAD_TOP - PAD_BOTTOM);
  const toPath = (items: ChartPoint[], offset: number) =>
    items
      .map(
        (point, index) =>
          `${index === 0 ? "M" : "L"}${x(index + offset).toFixed(1)},${y(point.total).toFixed(1)}`,
      )
      .join(" ");

  const actualPoints = points.slice(0, lastActual + 1);
  const line = toPath(actualPoints, 0);
  const area = `${line} L${x(lastActual)},${HEIGHT} L0,${HEIGHT} Z`;
  const forecastLine = toPath(points.slice(lastActual), lastActual);

  function onMove(event: MouseEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    const index = Math.round(share * (points.length - 1));
    setHovered(Math.min(points.length - 1, Math.max(0, index)));
  }

  const active = hovered === null ? null : points[hovered];
  const last = points[lastActual];
  const leftShare = hovered === null ? 0 : hovered / (points.length - 1);

  return (
    <figure className="usage-chart">
      <figcaption>
        Papers analyzed, total per {PERIOD_NAMES[granularity]}
      </figcaption>
      <div
        className="usage-chart-plot"
        onMouseMove={onMove}
        onMouseLeave={() => setHovered(null)}
      >
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`Papers analyzed grew to ${last.total} by ${formatPeriod(last.start, granularity)}.`}
        >
          <defs>
            <linearGradient id="usage-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#2e7a55" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#2e7a55" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <line className="usage-baseline" x1="0" x2={WIDTH} y1={HEIGHT - 0.5} y2={HEIGHT - 0.5} />
          <path d={area} fill="url(#usage-fill)" />
          <path className="usage-forecast" d={forecastLine} />
          <path className="usage-line" d={line} />
          {active && hovered !== null && (
            <line
              className="usage-crosshair"
              x1={x(hovered)}
              x2={x(hovered)}
              y1={0}
              y2={HEIGHT}
            />
          )}
        </svg>
        <span
          className="usage-dot current"
          style={{
            left: `${(x(lastActual) / WIDTH) * 100}%`,
            top: `${(y(last.total) / HEIGHT) * 100}%`,
          }}
        />
        {active && hovered !== null && (
          <>
            <span
              className={`usage-dot ${active.expected ? "expected" : ""}`}
              style={{
                left: `${leftShare * 100}%`,
                top: `${(y(active.total) / HEIGHT) * 100}%`,
              }}
            />
            <div
              className="usage-tooltip"
              role="status"
              style={{
                left: `${leftShare * 100}%`,
                transform: `translateX(${leftShare > 0.6 ? "-100%" : leftShare < 0.4 ? "0" : "-50%"})`,
              }}
            >
              <strong>
                {active.expected ? "Expected ~" : ""}
                {active.total.toLocaleString()} total
              </strong>
              <span>
                {formatPeriod(active.start, granularity)} · +{active.count}
              </span>
            </div>
          </>
        )}
      </div>
      <div className="usage-axis" aria-hidden="true">
        <span>{shortLabel(points[0].start, granularity)}</span>
        <span>{shortLabel(points[points.length - 1].start, granularity)}</span>
      </div>
      <div className="usage-legend">
        <span>
          <i className="usage-legend-line" aria-hidden="true" /> Analyzed
        </span>
        <span>
          <i className="usage-legend-line expected" aria-hidden="true" />{" "}
          Expected growth
        </span>
      </div>
      <div className="visually-hidden">
      <table>
        <caption>Papers analyzed per {PERIOD_NAMES[granularity]}</caption>
        <thead>
          <tr>
            <th>Period</th>
            <th>New</th>
            <th>Total</th>
            <th>Kind</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.start}>
              <td>{formatPeriod(point.start, granularity)}</td>
              <td>{point.count}</td>
              <td>{point.total}</td>
              <td>{point.expected ? "Expected" : "Analyzed"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </figure>
  );
}
