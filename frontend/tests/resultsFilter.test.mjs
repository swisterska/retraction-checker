import assert from "node:assert/strict";
import test from "node:test";
import { filterFindings, searchFindings, sortFindings } from "../src/resultsFilter.ts";

const findings = [
  {
    reference_id: 1,
    title: "Example article",
    authors: "Smith, A.",
    doi: "10.1234/example",
    is_retracted: true,
    verification_status: "retracted",
  },
  {
    reference_id: 2,
    title: "Verified paper",
    authors: "Brown, B.",
    doi: "10.1234/verified",
    is_retracted: false,
    verification_status: "verified",
  },
  {
    reference_id: 3,
    title: "Missing DOI article",
    authors: "Taylor, D.",
    doi: null,
    is_retracted: false,
    verification_status: "missing_doi",
  },
  {
    reference_id: 4,
    title: "No notice article",
    authors: "Jones, E.",
    doi: "   ",
    is_retracted: null,
    verification_status: "not_verified",
  },
  {
    reference_id: 5,
    title: "DOI could not be confirmed",
    authors: "Green, F.",
    doi: "10.1234/unconfirmed",
    is_retracted: false,
    verification_status: "not_verified",
  },
];

test("all filter returns every finding", () => {
  assert.deepEqual(filterFindings(findings, "all"), findings);
});

test("retracted filter returns only retracted findings", () => {
  assert.deepEqual(
    filterFindings(findings, "retracted").map(
      ({ reference_id }) => reference_id,
    ),
    [1],
  );
});

test("missing DOI filter includes absent, blank, and explicitly missing DOI findings", () => {
  assert.deepEqual(
    filterFindings(findings, "missing_doi").map(
      ({ reference_id }) => reference_id,
    ),
    [3, 4],
  );
});

test("verified filter returns only confirmed references", () => {
  assert.deepEqual(
    filterFindings(findings, ["verified"]).map(
      ({ reference_id }) => reference_id,
    ),
    [2],
  );
});

test("no retraction notice found filter returns only neutral findings", () => {
  assert.deepEqual(
    filterFindings(findings, ["not_verified"]).map(
      ({ reference_id }) => reference_id,
    ),
    [4, 5],
  );
});

test("unchecked filter includes missing DOI and unconfirmed DOI references", () => {
  assert.deepEqual(
    filterFindings(findings, "unchecked").map(
      ({ reference_id }) => reference_id,
    ),
    [3, 4, 5],
  );
});

test("multiple filters can be combined in the dropdown selection", () => {
  assert.deepEqual(
    filterFindings(findings, ["missing_doi", "not_verified"]).map(
      ({ reference_id }) => reference_id,
    ),
    [3, 4, 5],
  );
});

test("reference search matches title, author, DOI and citation fragments", () => {
  assert.deepEqual(
    searchFindings(findings, "example").map(({ reference_id }) => reference_id),
    [1],
  );
  assert.deepEqual(
    searchFindings(findings, "brown").map(({ reference_id }) => reference_id),
    [2],
  );
  assert.deepEqual(
    searchFindings(findings, "10.1234/verified").map(
      ({ reference_id }) => reference_id,
    ),
    [2],
  );
  assert.deepEqual(
    searchFindings(
      findings,
      "Example article. Smith, A. DOI: 10.1234/example",
    ).map(({ reference_id }) => reference_id),
    [1],
  );
});


test("references can be sorted by publication year in both directions", () => {
  const papers = [
    { ...findings[0], year: 2020 },
    { ...findings[1], year: 2017 },
    { ...findings[2], year: null },
  ];
  assert.deepEqual(sortFindings(papers, "year_desc").map(({ reference_id }) => reference_id), [1, 2, 3]);
  assert.deepEqual(sortFindings(papers, "year_asc").map(({ reference_id }) => reference_id), [2, 1, 3]);
});

test("references can be sorted alphabetically in both directions", () => {
  assert.deepEqual(sortFindings(findings, "title_asc").map(({ reference_id }) => reference_id), [5, 1, 3, 4, 2]);
  assert.deepEqual(sortFindings(findings, "title_desc").map(({ reference_id }) => reference_id), [2, 4, 3, 1, 5]);
});
