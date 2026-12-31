import type { DocFlowStep, ICPGap, ICPResult, IcpInput, PartialICPData } from '../../shared/types';
import { callTool, type Listeners } from './api';
import { saveResult } from './saveResult';

export type { DocFlowStep, ICPGap, ICPResult, PartialICPData };

export async function runICPChain(
  input: IcpInput, on: Listeners<PartialICPData>,
): Promise<ICPResult> {
  const result = await callTool<ICPResult, PartialICPData>('icp', input, on);
  on.onProgress?.('Saving results...');
  const id = await saveResult('icp_results', {
    company_name: input.companyName,
    icp_provided: !!input.icpText.trim(),
    gap_analysis: result.gapAnalysis,
    doc_flow: result.docFlow,
    overall_score: result.overallScore,
    scomet_score: result.scometScore,
    ear_score: result.earScore,
  });
  return { ...result, id };
}
