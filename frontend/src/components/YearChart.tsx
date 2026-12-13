import { useMemo, useState } from "react";
import type { Finding } from "../shared/types";
import { hasExpressionOfConcern } from "../shared/helpers";

/** Chart status: the stored status, with expressions of concern shown separately,
 * as in the list of references. */
type Status = Finding["verification_status"] | "concern";

/** Stack order from the baseline up. Chosen so neighbouring colors stay
 * distinguishable with color-vision deficiency (checked with the palette
 * validator); every status also has a text label in the legend and tooltip. */
const SEGMENTS: { status: Status; label: string; color: string }[] = [
  { status: "verified", label: "Verified", color: "#3d8a62" },
  { status: "missing_doi", label: "Missing DOI", color: "#e0a526" },
  { status: "retracted", label: "Retracted", color: "#dc3c3d" },
  { status: "concern", label: "Expression of concern", color: "#5b8fd6" },
  { status: "not_verified", label: "Not confirmed", color: "#a7b1ab" },
];

/** More distinct years than this are folded into one "older" bar. */
const MAX_YEAR_BARS = 16;
const NO_YEAR = "No year";

type YearGroup = {
  key: string;
  label: string;
  total: number;
  counts: Record<Status, number>;
  /** Publication years covered by this bar; ``null`` for references without a year. */
  range: { from: number; to: number } | null;
};

/** The year bar the user clicked, used to filter the reference list. */
export type YearSelection = {
  key: string;
  label: string;
  range: { from: number; to: number } | null;
};

/** Does a reference belong to the selected year bar? */
export function matchesYear(finding: Finding, selection: YearSelection): boolean {
  const year = typeof finding.year === "number" && finding.year > 0 ? finding.year : null;
  if (selection.range === null) return year === null;
  return year !== null && year >= selection.range.from && year <= selection.range.to;
}

function emptyCounts(): Record<Status, number> {
  return { verified: 0, missing_doi: 0, retracted: 0, concern: 0, not_verified: 0 };
}

function groupByYear(findings: Finding[]): YearGroup[] {
  const byYear = new Map<number, Record<Status, number>>();
  const noYear = emptyCounts();
  for (const finding of findings) {
    const status: Status = hasExpressionOfConcern(finding)
      ? "concern"
      : (finding.verification_status ?? "not_verified");
    if (typeof finding.year === "number" && finding.year > 0) {
      const counts = byYear.get(finding.year) ?? emptyCounts();
      counts[status] += 1;
      byYear.set(finding.year, counts);
    } else {
      noYear[status] += 1;
    }
  }

  const years = [...byYear.keys()].sort((a, b) => a - b);
  const groups: YearGroup[] = [];
  let shown = years;
  if (years.length > MAX_YEAR_BARS) {
    const folded = years.slice(0, years.length - (MAX_YEAR_BARS - 1));
    shown = years.slice(folded.length);
    const counts = emptyCounts();
    for (const year of folded) {
      const yearCounts = byYear.get(year)!;
      for (const { status } of SEGMENTS) counts[status] += yearCounts[status];
    }
    const lastFolded = folded[folded.length - 1];
    groups.push({
      key: "older",
      label: `≤ ${lastFolded}`,
      total: Object.values(counts).reduce((sum, value) => sum + value, 0),
      counts,
      range: { from: 0, to: lastFolded },
    });
  }
  for (const year of shown) {
    const counts = byYear.get(year)!;
    groups.push({
      key: String(year),
      label: String(year),
      total: Object.values(counts).reduce((sum, value) => sum + value, 0),
      counts,
      range: { from: year, to: year },
    });
  }
  const noYearTotal = Object.values(noYear).reduce((sum, value) => sum + value, 0);
  if (noYearTotal > 0) {
    groups.push({
      key: "none",
      label: NO_YEAR,
      total: noYearTotal,
      counts: noYear,
      range: null,
    });
  }
  return groups;
}

function percent(part: number, total: number) {
  return total ? Math.round((part / total) * 100) : 0;
}

/** Stacked bars: how many references from each publication year were checked. */
export function YearChart({
  findings,
  selected = null,
  onSelect,
}: {
  findings: Finding[];
  selected?: YearSelection | null;
  onSelect?: (selection: YearSelection | null) => void;
}) {
  const groups = useMemo(() => groupByYear(findings), [findings]);
  const [hovered, setHovered] = useState<string | null>(null);
  if (groups.length === 0) return null;

  const maxTotal = Math.max(...groups.map((group) => group.total));
  const totals = emptyCounts();
  for (const group of groups) {
    for (const { status } of SEGMENTS) totals[status] += group.counts[status];
  }
  const allTotal = findings.length;
  const focusKey = hovered ?? selected?.key ?? null;
  const active = groups.find((group) => group.key === focusKey) ?? null;
  const summary = active ?? {
    label: "All years",
    total: allTotal,
    counts: totals,
  };

  return (
    <section className="year-chart" aria-labelledby="year-chart-title">
      <div className="year-chart-head">
        <div>
          <p className="eyebrow">BY PUBLICATION YEAR</p>
          <h2 id="year-chart-title">References by year</h2>
        </div>
        <div className="year-chart-summary" aria-live="polite">
          <strong>
            {summary.label === NO_YEAR
              ? "Without a year"
              : summary.label === "All years"
                ? "All years"
                : `From ${summary.label}`}
            : {summary.counts.verified} of {summary.total} verified
          </strong>
          <span>
            {percent(summary.counts.verified, summary.total)}% verified
            {summary.counts.retracted > 0 &&
              ` · ${summary.counts.retracted} retracted`}
            {summary.counts.concern > 0 &&
              ` · ${summary.counts.concern} expression of concern`}
            {summary.counts.missing_doi > 0 &&
              ` · ${summary.counts.missing_doi} missing DOI`}
            {summary.counts.not_verified > 0 &&
              ` · ${summary.counts.not_verified} not confirmed`}
          </span>
        </div>
      </div>

      <div
        className="year-chart-plot"
        role="img"
        aria-label={`${totals.verified} of ${allTotal} references verified across ${groups.length} publication years.`}
        onMouseLeave={() => setHovered(null)}
      >
        {groups.map((group) => (
          <button
            type="button"
            key={group.key}
            className={`year-bar ${focusKey === group.key ? "active" : ""} ${selected?.key === group.key ? "selected" : ""} ${focusKey && focusKey !== group.key ? "dimmed" : ""}`}
            aria-pressed={selected?.key === group.key}
            onClick={() =>
              onSelect?.(
                selected?.key === group.key
                  ? null
                  : { key: group.key, label: group.label, range: group.range },
              )
            }
            onMouseEnter={() => setHovered(group.key)}
            onFocus={() => setHovered(group.key)}
            onBlur={() => setHovered(null)}
            aria-label={`${group.label}: ${group.counts.verified} of ${group.total} verified. ${selected?.key === group.key ? "Click to show all years." : "Click to show only these references."}`}
          >
            <span className="year-bar-total">{group.total}</span>
            <span
              className="year-bar-stack"
              style={{ height: `${(group.total / maxTotal) * 100}%` }}
            >
              {SEGMENTS.map(({ status, color }) =>
                group.counts[status] > 0 ? (
                  <span
                    key={status}
                    className="year-bar-segment"
                    style={{
                      flexGrow: group.counts[status],
                      background: color,
                    }}
                  />
                ) : null,
              )}
            </span>
            <span className="year-bar-label">{group.label}</span>
          </button>
        ))}
      </div>

      <p className="year-chart-hint">
        {selected
          ? `Showing references from ${selected.label === NO_YEAR ? "no year" : selected.label} below. Click the bar again to show all years.`
          : "Click a year to show only its references below."}
      </p>
      <ul className="year-chart-legend">
        {SEGMENTS.map(({ status, label, color }) => (
          <li key={status}>
            <i style={{ background: color }} aria-hidden="true" />
            {label}
            <b>{totals[status]}</b>
          </li>
        ))}
      </ul>

      <div className="visually-hidden">
      <table>
        <caption>References by publication year and status</caption>
        <thead>
          <tr>
            <th>Year</th>
            {SEGMENTS.map(({ label }) => (
              <th key={label}>{label}</th>
            ))}
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <tr key={group.key}>
              <td>{group.label}</td>
              {SEGMENTS.map(({ status }) => (
                <td key={status}>{group.counts[status]}</td>
              ))}
              <td>{group.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </section>
  );
}
