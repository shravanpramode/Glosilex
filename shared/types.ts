// Shapes that both the web page and the server functions use.

export interface RuleChunk {
  id?: string;
  document_name: string;
  jurisdiction?: string;
  category?: string;
  section: string;
  clause_id: string;
  page?: number | null;
  content: string;
  source_url?: string | null;
  similarity?: number;
  rank_score?: number;
}

export type ErrorCode =
  | 'no_credit' | 'bad_key' | 'not_configured' | 'busy' | 'timeout' | 'too_large'
  | 'bad_request' | 'too_many_requests' | 'search_failed' | 'no_rules'
  | 'bad_output' | 'refused' | 'network' | 'unknown';

export interface RetryNotice { attempt: number; maxAttempts: number; delayMs: number; reason: string }

/** One line of the stream a server function sends back (newline-delimited JSON). */
export type ToolEvent =
  | { type: 'progress'; step: string }
  | ({ type: 'retry' } & RetryNotice)
  | { type: 'partial'; data: unknown }
  | { type: 'result'; data: unknown }
  | { type: 'error'; code: ErrorCode; message: string };

// ── Ask ─────────────────────────────────────────────────────────────────────
export interface AskInput {
  question: string;
  jurisdictions: string[];
  documentText?: string | null;
  earlierAnalysis?: string | null;
  /** Lets a short follow-up reuse the rules already found. Only ids travel, never rule text. */
  previous?: { topic: string; jurisdictions: string[]; chunkIds: string[] } | null;
}
export interface AskOutput { answer: string; chunks: RuleChunk[]; searchedJurisdictions: string[]; model: string }

// ── Classify ────────────────────────────────────────────────────────────────
export interface ClassificationResult {
  id?: string;
  extractedSpecs: any;
  scometFinding: string;
  earFinding: string;
  crossJurisdictionNote: string;
  finalDetermination: any;
  chunksUsed?: any[];
}
export interface PartialClassificationData {
  lastCompletedStep: 1 | 2 | 3 | 4;
  extractedSpecs?: any;
  specsString?: string;
  scometFinding?: string;
  earFinding?: string;
  allChunks?: any[];
  crossJurisdictionNote?: string;
}
export interface ClassifyInput {
  productInput: string;
  documentText?: string;
  jurisdictions: string[];
  partial?: PartialClassificationData;
}

// ── Contracts ───────────────────────────────────────────────────────────────
export interface ClauseAudit {
  category: string;
  status: 'ADEQUATE' | 'WEAK' | 'MISSING';
  extractedText: string | null;
  riskLevel: 'HIGH' | 'MEDIUM' | 'LOW';
  riskReason: string;
  jurisdiction: string;
  citation: string;
  generatedClauseText?: string;
}
export interface ContractResult {
  id?: string;
  overallRisk: 'HIGH' | 'MEDIUM' | 'LOW';
  riskScore: number;
  summary: string;
  clauseAudit: ClauseAudit[];
  chunksUsed?: any[];
  confidenceScore?: number;
  confidenceNote?: string;
  retrievalWarning?: boolean;
  retrievalWarningMessage?: string;
  /** Set when a clause cites a document the rule search did not return. */
  citationWarning?: string;
  contractSummary?: {
    sellerName?: string;
    buyerName?: string;
    buyerCountry?: string;
    products?: Array<{ description: string; technicalParams?: string; quantity?: string; unitPrice?: string }>;
    totalOrderValue?: string;
    deliveryTerms?: string;
    poReference?: string;
    contractDate?: string;
    governingLaw?: string;
  };
}
export interface PartialContractData {
  lastCompletedStep: 1 | 2 | 3 | 4;
  extractedClauses?: any[];
  productSummary?: any;
  extractedClausesString?: string;
  productSummaryString?: string;
  step2Response?: string;
  combinedContext?: string;
  allChunks?: any[];
  adequacyAssessment?: ClauseAudit[];
  step3Confidence?: { confidenceScore: number; confidenceNote: string };
  gapList?: any[];
}
export interface ContractInput {
  contractText: string;
  contractName: string;
  reviewScope: string[];
  jurisdictions: string[];
  partial?: PartialContractData;
}

// ── ICP ─────────────────────────────────────────────────────────────────────
export interface ICPGap {
  component: string;
  status: 'Present' | 'Partial' | 'Missing';
  jurisdiction: string;
  priority: 'P1' | 'P2' | 'P3';
  gapDescription: string;
  citation: string;
  sopText?: string;
  evidence?: string;
}
export interface DocFlowStep {
  stepNumber: number;
  label: string;
  type: 'Policy' | 'Procedure' | 'Record' | 'Form';
  jurisdictionTags: string[];
}
export interface ICPResult {
  id?: string;
  gapAnalysis: ICPGap[];
  docFlow: DocFlowStep[];
  overallScore: number;
  scometScore: number;
  earScore: number;
  chunksUsed?: any[];
}
export interface PartialICPData {
  /** Steps are numbered 2 to 6; step 1 (a summary of the document) was removed. */
  lastCompletedStep: 2 | 3 | 4 | 5 | 6;
  scometMapping?: string;
  earMapping?: string;
  allChunks?: any[];
  gapList?: ICPGap[];
  gapListWithSop?: ICPGap[];
}
export interface IcpInput {
  icpText: string;
  companyName: string;
  jurisdictions: string[];
  partial?: PartialICPData;
}

// ── Report ──────────────────────────────────────────────────────────────────
export interface ReportInput { moduleType: 'classification' | 'icp' | 'contract' | 'combined'; report: unknown }
export interface ReportOutput { summary: string }
