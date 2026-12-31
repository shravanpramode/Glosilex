import type { ClauseAudit, ContractInput, ContractResult, PartialContractData } from '../../shared/types';
import { callTool, type Listeners } from './api';
import { saveResult } from './saveResult';

export type { ClauseAudit, ContractResult, PartialContractData };

export async function runContractChain(
  input: ContractInput, on: Listeners<PartialContractData>,
): Promise<ContractResult> {
  const result = await callTool<ContractResult, PartialContractData>('contracts', input, on);
  const id = await saveResult('contract_results', {
    contract_name: input.contractName,
    review_scope: input.reviewScope,
    jurisdictions: input.jurisdictions,
    clause_audit: result.clauseAudit,
    generated_clauses: result.clauseAudit.filter(c => c.generatedClauseText),
    overall_risk: result.overallRisk,
    risk_score: result.riskScore,
    confidence_score: result.confidenceScore,
    confidence_note: result.confidenceNote,
    summary: result.summary,
  });
  return { ...result, id };
}
