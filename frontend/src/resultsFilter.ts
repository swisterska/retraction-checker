import { hasExpressionOfConcern } from "./shared/helpers.ts";

export type ResultsFilter =
  | "all"
  | "retracted"
  | "concern"
  | "verified"
  | "missing_doi"
  | "not_verified"
  | "unchecked";
export type ResultsFilterSelection = ResultsFilter[];
export type ResultsSort = "year_desc" | "year_asc" | "title_asc" | "title_desc";

type FilterableFinding = {
  doi: string | null;
  is_retracted: boolean | null;
  verification_status: string;
  verification_note?: string | null;
  title?: string | null;
  authors?: string | null;
  year?: number | null;
  pmid?: string | null;
};

export function filterFindings<T extends FilterableFinding>(
  findings: T[],
  filter: ResultsFilterSelection | ResultsFilter,
): T[] {
  const selectedFilters = Array.isArray(filter)
    ? filter.length
      ? filter
      : ["all"]
    : [filter];

  if (selectedFilters.includes("all")) {
    return findings;
  }

  const matches = new Set(selectedFilters);

  return findings.filter((item) => {
    const concern = hasExpressionOfConcern(item);
    if (matches.has("retracted") && item.is_retracted === true) {
      return true;
    }
    if (matches.has("concern") && concern) {
      return true;
    }
    if (matches.has("verified") && item.verification_status === "verified") {
      return true;
    }
    if (
      matches.has("missing_doi") &&
      (!item.doi?.trim() || item.verification_status === "missing_doi")
    ) {
      return true;
    }
    if (
      matches.has("not_verified") &&
      item.verification_status === "not_verified" &&
      !concern
    ) {
      return true;
    }
    if (
      matches.has("unchecked") &&
      item.is_retracted !== true &&
      !concern &&
      (item.verification_status === "missing_doi" ||
        item.verification_status === "not_verified")
    ) {
      return true;
    }
    return false;
  });
}


export function sortFindings<T extends FilterableFinding>(
  findings: T[],
  sort: ResultsSort,
): T[] {
  return [...findings].sort((left, right) => {
    if (sort === "year_desc" || sort === "year_asc") {
      if (left.year == null) return right.year == null ? 0 : 1;
      if (right.year == null) return -1;
      return sort === "year_desc" ? right.year - left.year : left.year - right.year;
    }
    const leftTitle = left.title?.trim() || "";
    const rightTitle = right.title?.trim() || "";
    if (!leftTitle) return rightTitle ? 1 : 0;
    if (!rightTitle) return -1;
    const comparison = leftTitle.localeCompare(rightTitle, undefined, { sensitivity: "base" });
    return sort === "title_asc" ? comparison : -comparison;
  });
}

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u2019']/g, "")
    .split(/\s+/)
    .map((part) =>
      part
        .replace(/^[^\p{L}\p{N}]+/gu, "")
        .replace(/[.,:;!?]+$/g, "")
        .replace(/[^\p{L}\p{N}/.-]+/gu, " ")
        .trim(),
    )
    .filter(Boolean)
    .join(" ");
}

function buildCitationText<T extends FilterableFinding>(item: T): string {
  const title = item.title?.trim();
  const authors = item.authors?.trim();
  const year = item.year != null ? String(item.year) : "";
  const doi = item.doi?.trim();

  return [title, authors, year, doi ? `DOI: ${doi}` : ""]
    .filter(Boolean)
    .join(" ");
}

export function searchFindings<T extends FilterableFinding>(
  findings: T[],
  query: string,
): T[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return findings;
  }

  const normalizedQuery = normalizeSearchText(trimmed);
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);

  return findings.filter((item) => {
    const haystack = [
      item.title,
      item.authors,
      item.doi,
      item.pmid,
      item.year != null ? String(item.year) : "",
      item.title && item.authors ? `${item.title} ${item.authors}` : "",
      buildCitationText(item),
    ]
      .filter(Boolean)
      .join(" ");

    const normalizedHaystack = normalizeSearchText(haystack);

    return tokens.every((token) => normalizedHaystack.includes(token));
  });
}
