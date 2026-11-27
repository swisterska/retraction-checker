export type User = { id: number; email: string };

export type Document = {
  id: number;
  filename: string;
  document_title: string | null;
  upload_date: string;
  last_checked_at: string | null;
  processing_status: string;
  total_references: number;
  retracted_references: number;
};

export type AnalysisReport = {
  document: {
    id: number | string;
    filename: string;
    document_title?: string | null;
    upload_date: string;
    last_checked_at?: string | null;
    processing_status: string;
  };
  total_references: number;
  retracted_references: number;
  results: Finding[];
};

export type Finding = {
  reference_id: number;
  title: string | null;
  authors: string | null;
  year: number | null;
  doi: string | null;
  pmid: string | null;
  is_retracted: boolean | null;
  verification_status:
    | "retracted"
    | "verified"
    | "not_verified"
    | "missing_doi";
  verification_note: string | null;
  detection_method: string | null;
  retracted_publication: null | {
    title: string | null;
    doi: string | null;
    source: string | null;
    retraction_reason: string | null;
  };
};
