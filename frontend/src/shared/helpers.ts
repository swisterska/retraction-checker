import type { Document, Finding } from "./types";

export function formatTimestamp(value?: string | null): string {
  return value ? new Date(value).toLocaleString() : "Not checked yet";
}

// The backend starts the note for papers with an expression of concern with this text
// (app/services/retractions.py, NOTICE_NOTES).
const CONCERN_NOTE_PREFIX = "Retraction Watch lists an expression of concern";

export function hasExpressionOfConcern(item: { verification_note?: string | null }): boolean {
  return Boolean(item.verification_note?.startsWith(CONCERN_NOTE_PREFIX));
}

export function verificationLabel(
  status: Finding["verification_status"],
  note?: string | null,
): string {
  if (note?.startsWith(CONCERN_NOTE_PREFIX)) {
    return "Expression of concern";
  }
  switch (status) {
    case "retracted":
      return "Retracted";
    case "verified":
      return "Verified";
    case "missing_doi":
      return "Missing DOI";
    case "not_verified":
      return "No retraction notice found";
    default:
      return "No retraction notice found";
  }
}

export function verificationInfo(status: Finding["verification_status"]): string {
  switch (status) {
    case "retracted":
      return "This reference is listed as retracted in Retraction Watch.";
    case "verified":
      return "The DOI matches the citation and no retraction notice was found in Retraction Watch.";
    case "missing_doi":
      return "No DOI was available, so this reference could not be checked automatically.";
    case "not_verified":
      return "No active retraction notice was found in Retraction Watch. This reference is not flagged, but it should still be reviewed if the citation or DOI is uncertain.";
    default:
      return "No active retraction notice was found in Retraction Watch. This reference is not flagged, but it should still be reviewed if the citation or DOI is uncertain.";
  }
}

export function verificationClass(
  status: Finding["verification_status"],
  note?: string | null,
): string {
  if (note?.startsWith(CONCERN_NOTE_PREFIX)) {
    return "missing";
  }
  switch (status) {
    case "retracted":
      return "warning";
    case "verified":
      return "clear";
    case "missing_doi":
      return "missing";
    case "not_verified":
      return "clear";
    default:
      return "clear";
  }
}

export function mergeDocuments(current: Document[], incoming: Document[]) {
  const unique = new Map<number, Document>();

  for (const document of [...current, ...incoming]) {
    unique.set(document.id, document);
  }

  return [...unique.values()].sort(
    (left, right) =>
      new Date(right.upload_date).getTime() -
      new Date(left.upload_date).getTime(),
  );
}
