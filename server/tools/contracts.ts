import { callModel } from '../answerModel.js';
import { onlyTheseDocuments, sourcesNotFound } from '../citations.js';
import { CONTRACT_CHAIN, GLOBAL_SYSTEM_PROMPT } from '../prompts.js';
import { hypotheticalRule } from '../hyde.js';
import { formatRules, searchRules } from '../search.js';
import { ToolError } from '../errors.js';
import type { Run } from '../run.js';
import type { ClauseAudit, ContractInput, ContractResult, RuleChunk } from '../../shared/types.js';

/** Names each clause that cites a document the rule search did not return. The contract's own words are left out. */
export function clauseCitationWarning(clauses: ClauseAudit[], chunks: Pick<RuleChunk, 'document_name'>[]): string | undefined {
  const found = clauses.flatMap(c => {
    const missing = sourcesNotFound([c.citation, c.riskReason, c.generatedClauseText].join('\n'), chunks);
    return missing.length ? [`${c.category} (${missing.join(', ')})`] : [];
  });
  if (!found.length) return undefined;
  return `Check these clauses: ${found.join('; ')}. Each cites a document, shown in brackets, that the rule search did not return for this contract. Treat any point that relies on it as unconfirmed.`;
}

export async function runContractReview(run: Run, input: ContractInput): Promise<ContractResult> {
  const { contractText, contractName, reviewScope, jurisdictions, partial: partialData } = input;

  // ── Shared variables across all steps (declared once here) ────────────
  let extractedClauses: any[] = [];
  let productSummary: any = {};
  let extractedClausesString = '';
  let productSummaryString = '';
  let step2Response = '';
  let combinedContext = '';
  let allChunks: any[] = [];
  let adequacyAssessment: ClauseAudit[] = [];
  let step3Confidence = {
    confidenceScore: 75,
    confidenceNote: 'Moderate — confidence not explicitly assessed'
  };
  let gapList: any[] = [];

  // Step 1: Extract clauses  
  if (partialData && partialData.lastCompletedStep >= 1 && partialData.extractedClauses) {
    run.progress('Extracting contract clauses...');
    extractedClauses = partialData.extractedClauses;
    productSummary = partialData.productSummary ?? {};
    extractedClausesString = partialData.extractedClausesString!;
    productSummaryString = partialData.productSummaryString!;
  } else {
    run.progress('Extracting contract clauses...');
    const step1System = `${GLOBAL_SYSTEM_PROMPT}\n\n${CONTRACT_CHAIN.step1_extractClauses.replace('{{text}}', '')}`;
    const step1Response = await callModel(run, { system: step1System, user: contractText, temperature: 0.0, json: true });
    productSummary = {};
    try {
      const step1Parsed = JSON.parse(step1Response);
      if (Array.isArray(step1Parsed)) {
        extractedClauses = step1Parsed;
      } else {
        extractedClauses = step1Parsed.clauses || [];
        productSummary = step1Parsed.productSummary || {};
      }
    } catch (e) {
      extractedClauses = [];
    }
    extractedClausesString = JSON.stringify(extractedClauses);
    productSummaryString = JSON.stringify(productSummary);
    run.partial({ lastCompletedStep: 1, extractedClauses, productSummary, extractedClausesString, productSummaryString });
  }

  // Step 2: Retrieve regulatory requirements  
  if (partialData && partialData.lastCompletedStep >= 2 && partialData.step2Response) {
    run.progress('Retrieving regulatory requirements...');
    step2Response = partialData.step2Response;
    combinedContext = partialData.combinedContext!;
    allChunks = [...(partialData.allChunks ?? [])];
  } else {
    run.progress('Retrieving regulatory requirements...');
    let scometContext = '';
    const productContext = productSummary?.products?.map((p: any) => p.description).join(', ')
      || productSummary?.productName
      || contractName;

    if (jurisdictions.includes('SCOMET_INDIA')) {
      const scometContractQuery = `SCOMET export control contract clauses for: ${productContext}. Required: SCOMET license authorization reference number export compliance end-use certificate end-user statement re-export restriction prohibited diversion force majeure regulatory change DGFT India audit rights suspension termination license denial revocation notification contractual obligation SCOMET List`;
      const scometContractHyde = await hypotheticalRule(run,
        `SCOMET India export control contract clause requirements: ${scometContractQuery}`
      );
      const scometChunks = await searchRules(run, { textForMeaning: scometContractHyde, words: scometContractQuery, jurisdictions: ['SCOMET_INDIA'], count: 5 });
    allChunks = [...allChunks, ...scometChunks];
    scometContext = formatRules(scometChunks);
    }

    let earContext = '';
    if (jurisdictions.includes('EAR_US')) {
      const earContractQuery = `US EAR BIS export control contract clauses for: ${productContext}. Required: export license number ECCN classification re-export restriction prohibited end-use end-user diversion clause license exception conditions deemed export technology transfer deemed re-export FDPR foreign direct product rule audit right regulatory change notification termination right 15 CFR Part 736 Part 744 BIS compliance`;
      const earContractHyde = await hypotheticalRule(run,
        `US EAR BIS export control contract clause requirements: ${earContractQuery}`
      );
      const earChunks = await searchRules(run, { textForMeaning: earContractHyde, words: earContractQuery, jurisdictions: ['EAR_US'], count: 5 });
    allChunks = [...allChunks, ...earChunks];
    earContext = formatRules(earChunks);
    }

    combinedContext = `SCOMET CONTEXT:\n${scometContext}\n\nEAR CONTEXT:\n${earContext}`;
    const step2System = `${GLOBAL_SYSTEM_PROMPT}\n\n${CONTRACT_CHAIN.step2_retrieveRequirements.replace('{{context}}', '')}${onlyTheseDocuments(allChunks)}`;
    step2Response = await callModel(run, { system: step2System, user: 'Retrieve required clauses', context: combinedContext, temperature: 0.0, json: true });
    run.partial({ lastCompletedStep: 2, extractedClauses, productSummary, extractedClausesString, productSummaryString, step2Response, combinedContext, allChunks: [...allChunks] });
  }

  // Step 3: Assess adequacy  
  if (partialData && partialData.lastCompletedStep >= 3 && partialData.adequacyAssessment) {
    run.progress('Assessing clause adequacy...');
    adequacyAssessment = partialData.adequacyAssessment;
    step3Confidence = partialData.step3Confidence ?? step3Confidence;
  } else {
    run.progress('Assessing clause adequacy...');
    const step3System = `${GLOBAL_SYSTEM_PROMPT}\n\n${CONTRACT_CHAIN.step3_assessAdequacy
      .replace('{{extracted_clauses}}', () => extractedClausesString)
      .replace('{{product_summary}}', () => productSummaryString)
      .replace('{{requirements}}', () => step2Response)}${onlyTheseDocuments(allChunks)}`;
    const step3Response = await callModel(run, { system: step3System, user: 'Assess adequacy of clauses', context: combinedContext, temperature: 0.0, json: true });
    try {
      const parsedStep3 = JSON.parse(step3Response);
      adequacyAssessment = Array.isArray(parsedStep3)
        ? parsedStep3
        : (parsedStep3.clauses || []);
      if (!Array.isArray(parsedStep3)) {
        const missingForConf = (Array.isArray(parsedStep3.clauses) ? parsedStep3.clauses : [])
          .filter((c: any) => c.status === 'MISSING').length;
        const weakSingleJurisdiction = (Array.isArray(parsedStep3.clauses) ? parsedStep3.clauses : [])
          .filter((c: any) => c.status === 'WEAK').length;
        const computedConf = Math.max(10, Math.min(95,
          85 - (missingForConf * 4) - (weakSingleJurisdiction * 2)
        ));
        step3Confidence = {
          confidenceScore: computedConf,
          confidenceNote: parsedStep3.confidenceNote ?? 'Moderate — confidence not explicitly assessed'
        };
      }
    } catch (e) {
    }
    run.partial({ lastCompletedStep: 3, extractedClauses, productSummary, extractedClausesString, productSummaryString, step2Response, combinedContext, allChunks: [...allChunks], adequacyAssessment, step3Confidence });
  }

  // Filter adequacy assessment to only include categories in reviewScope
  adequacyAssessment = adequacyAssessment.filter(item =>
    reviewScope.some(scope =>
      scope.toLowerCase().includes(item.category.toLowerCase()) ||
      item.category.toLowerCase().includes(scope.toLowerCase().split('/')[0].trim())
    )
  );

  // With nothing assessed, the code below would call the contract "all adequate".
  if (!adequacyAssessment.length) throw new ToolError('bad_output', 'no clause was assessed');

  // Step 4: List gaps  
  if (partialData && partialData.lastCompletedStep >= 4 && partialData.gapList) {
    run.progress('Identifying gaps and risks...');
    gapList = partialData.gapList;
  } else {
    run.progress('Identifying gaps and risks...');
    const step4System = `${GLOBAL_SYSTEM_PROMPT}\n\n${CONTRACT_CHAIN.step4_listGaps.replace('{{assessment}}', () => JSON.stringify(adequacyAssessment))}`;
    const step4Response = await callModel(run, { system: step4System, user: 'List WEAK and MISSING clauses', temperature: 0.0, json: true });
    gapList = [];
    try {
      const parsedStep4 = JSON.parse(step4Response);
      gapList = Array.isArray(parsedStep4) ? parsedStep4 : (parsedStep4.gaps || parsedStep4.clauses || []);
    } catch (e) {
      gapList = adequacyAssessment
        .filter((c: any) => c.status === 'WEAK' || c.status === 'MISSING')
        .map((c: any) => ({
          item: c.category,
          status: c.status,
          priority: c.riskLevel === 'HIGH' ? 'P1' : c.riskLevel === 'MEDIUM' ? 'P2' : 'P3',
          jurisdiction: c.jurisdiction,
          description: c.riskReason,
          citation: c.citation
        }));
    }
    run.partial({ lastCompletedStep: 4, extractedClauses, productSummary, extractedClausesString, productSummaryString, step2Response, combinedContext, allChunks: [...allChunks], adequacyAssessment, step3Confidence, gapList });
  }
  
  // Declare parsedStep5 here so the try block can assign to it
    let parsedStep5: any = { clauses: [], riskScore: null, riskLevel: null, summary: null };

    // ── Declare finalResult BEFORE the gap check so it's always in scope ──
    let finalResult: ContractResult = {
      overallRisk: 'MEDIUM',
      riskScore: 50,
      summary: 'Analysis failed to complete properly.',
      clauseAudit: adequacyAssessment,
      confidenceScore: step3Confidence.confidenceScore,
      confidenceNote: step3Confidence.confidenceNote,
    };

    // Compute risk score deterministically (used in both paths)
    const missingCount = adequacyAssessment.filter((c: any) => c.status === 'MISSING').length;
    const weakCount = adequacyAssessment.filter((c: any) => c.status === 'WEAK').length;
    const computedRiskScore = Math.min(100, Math.max(10, (missingCount * 20) + (weakCount * 10)));

  // Step 5: Generate clause language (only needed when there are gaps)
    if (gapList.length > 0) {
            run.progress('Generating compliant clause language...');
      const step5System = `${GLOBAL_SYSTEM_PROMPT}\n\n${CONTRACT_CHAIN.step5_generateLanguage
        .replace('{{gaps}}', () => JSON.stringify(gapList))
        .replace('{{product_summary}}', () => productSummaryString)}${onlyTheseDocuments(allChunks)}`;
      const step5Response = await callModel(run, { system: step5System, user: 'Generate clause language', temperature: 0.0, json: true });

      try {
        // NOTE: use parsedStep5 (no 'const' — assigns to outer let)
        parsedStep5 = JSON.parse(step5Response);

        // Merge generated clauses back into the full adequacy assessment
        const mergedAudit = adequacyAssessment.map((item: any) => {
          if (item.status === 'ADEQUATE') {
            return { ...item, generatedClauseText: 'No remediation required. Existing clause is adequate.' };
          }
          const generatedMatch = parsedStep5.clauses?.find((c: any) => c.category === item.category);
          if (generatedMatch) {
            return {
              ...item,
              ...generatedMatch,
              generatedClauseText: generatedMatch.generatedClauseText
            };
          }
          return item;
        });

        // Compute overallRisk deterministically from the adequacy assessment — never from Step 5's guess
        const computedRisk: 'HIGH' | 'MEDIUM' | 'LOW' =
          missingCount > 0 ? 'HIGH' :
          weakCount >= 4 ? 'HIGH' :
          weakCount > 1 ? 'MEDIUM' :
          'LOW';
        
        // Normalize individual clause riskLevels — MISSING must always be HIGH
        const normalizedAudit = mergedAudit.map((c: any) => ({
          ...c,
          riskLevel: c.status === 'MISSING' ? 'HIGH' : c.riskLevel
        }));

        finalResult = {
          overallRisk: computedRisk,
          riskScore: computedRiskScore,
          // Confidence always sourced from Step 3 (authoritative adequacy pass) — never from Step 5
          confidenceScore: step3Confidence.confidenceScore,
          confidenceNote: step3Confidence.confidenceNote,
          summary: parsedStep5.summary || 'Analysis complete.',
          clauseAudit: normalizedAudit,
          contractSummary: productSummary
        };
      } catch (e) {
        // finalResult stays as the safe default declared above
      }

    } else {
      // All clauses ADEQUATE — assemble the all-adequate result directly
      run.progress('All clauses adequate — no remediation required.');

      const adequateAudit = adequacyAssessment.map((item: any) => ({
        ...item,
        generatedClauseText: 'No remediation required. Existing clause is adequate.'
      }));

      finalResult = {
        overallRisk: 'LOW',
        riskScore: computedRiskScore,
        confidenceScore: step3Confidence.confidenceScore,
        confidenceNote: step3Confidence.confidenceNote,
        summary: `This contract demonstrates a strong export control compliance posture. All ${adequacyAssessment.length} assessed clause categories are adequate under both ${jurisdictions.join(' and ')} requirements. No remediation is required.`,
        clauseAudit: adequateAudit,
        contractSummary: productSummary
      };
    }

  // ── Low-quality run detection ─────────────────────────────────────────
    const genericSectionPattern = /Section:\s*(AND COMPONENTS|General Prohibitions)\b/i;
    const noCitationPattern = /^Based on standard export control practice/i;

    const clausesWithPoorCitations = finalResult.clauseAudit.filter((c: any) => {
      if (!c.citation) return true;
      if (noCitationPattern.test(c.citation.trim())) return true;
      if (genericSectionPattern.test(c.citation)) return true;
      return false;
    }).length;

    // Count clauses that have at least one specific section reference (e.g. 8A301, ECCN, §734)
    const specificCitationPattern = /Section:\s*(8A|ECCN|§\d|3A|Part\s*7[0-9]{2}\s*§)/i;
    const clausesWithSpecificCitations = finalResult.clauseAudit.filter((c: any) =>
      c.citation && specificCitationPattern.test(c.citation)
    ).length;

    // Only flag as low quality when BOTH conditions hold:
    // 1. Confidence is below 65% (model itself expressed uncertainty)
    // 2. Fewer than 2 clauses have specific regulatory section citations
    const retrievalQualityLow =
      (finalResult.confidenceScore ?? 85) < 65 &&
      clausesWithSpecificCitations < 2;

    if (retrievalQualityLow) {
      (finalResult as any).retrievalWarning = true;
      (finalResult as any).retrievalWarningMessage =
        'Low retrieval quality detected on this run — specific regulatory sections could not be resolved. Results may be less precise. Consider re-running the analysis.';
    }
  
    return {
      ...finalResult,
      citationWarning: clauseCitationWarning(finalResult.clauseAudit, allChunks),
      chunksUsed: allChunks
    };
  
}
