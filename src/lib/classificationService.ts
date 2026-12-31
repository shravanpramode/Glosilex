import type { ClassificationResult, ClassifyInput, PartialClassificationData } from '../../shared/types';
import { callTool, type Listeners } from './api';
import { saveResult } from './saveResult';

export type { ClassificationResult, PartialClassificationData };

export async function runClassificationChain(
  input: ClassifyInput, on: Listeners<PartialClassificationData>,
): Promise<ClassificationResult> {
  const result = await callTool<ClassificationResult, PartialClassificationData>('classify', input, on);
  on.onProgress?.('Saving results...');
  const id = await saveResult('classification_results', {
    product_input: input.productInput,
    extracted_specs: result.extractedSpecs,
    scomet_finding: result.scometFinding,
    ear_finding: result.earFinding,
    cross_jurisdiction_note: result.crossJurisdictionNote,
    action_plan: JSON.stringify(result.finalDetermination.actionPlan || []),
    overall_risk: result.finalDetermination.riskLevel || 'Unknown',
  });
  return { ...result, id };
}
