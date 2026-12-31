import { callModel } from '../answerModel.js';
import { GLOBAL_SYSTEM_PROMPT, REPORT_SYNTHESIS_PROMPT } from '../prompts.js';
import { fill, type Run } from '../run.js';
import type { ReportInput, ReportOutput } from '../../shared/types.js';

export async function runReport(run: Run, { moduleType, report }: ReportInput): Promise<ReportOutput> {
  const results = JSON.stringify(report);
  const system = fill(`${GLOBAL_SYSTEM_PROMPT}\n\n${REPORT_SYNTHESIS_PROMPT}`, {
    classification_results: moduleType === 'classification' ? results : 'N/A',
    icp_results: moduleType === 'icp' ? results : 'N/A',
    contract_results: moduleType === 'contract' ? results : 'N/A',
  });
  return { summary: await callModel(run, { system, user: 'Synthesize executive summary' }) };
}
