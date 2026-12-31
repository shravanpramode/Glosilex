import { callModel } from '../answerModel.js';
import { ICP_CHAIN, GLOBAL_SYSTEM_PROMPT } from '../prompts.js';
import { formatRules, searchRules } from '../search.js';
import type { Run } from '../run.js';
import type { DocFlowStep, ICPGap, ICPResult, IcpInput } from '../../shared/types.js';

const ICP_COMPONENTS = [
  "Management Commitment & Policy Statement",
  "Export Control Officer Appointment",
  "Product Classification Procedures",
  "Customer & End-User Screening",
  "Transaction Screening & Red Flag Review",
  "License Determination Procedures",
  "License Application & Tracking",
  "Recordkeeping Policy (minimum 5 years)",
  "Employee Training Programme",
  "Auditing & Monitoring Procedures",
  "Violation Reporting & Escalation",
  "Third-Party / Intermediary Controls",
  "Technology Transfer & Deemed Export Controls",
  "Sanctions & Entity List Screening"
];

function calculateScore(gaps: ICPGap[], jurisdictionFilter?: string): number {
  let relevantGaps = gaps;
  if (jurisdictionFilter) {
    relevantGaps = gaps.filter(g => g.jurisdiction.includes(jurisdictionFilter) || g.jurisdiction === 'Both');
  }

  let sum = 0;
  for (const gap of relevantGaps) {
    if (gap.status === 'Present') sum += 1.0;
    else if (gap.status === 'Partial') sum += 0.5;
  }

  return relevantGaps.length === 0 ? 0 : (sum / relevantGaps.length) * 100;
}

function cleanJsonResponse(raw: string): string {
  return raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function parseArrayResponse(raw: string): any[] {
  try {
    const cleaned = cleanJsonResponse(raw);
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed)) return parsed;
    // Handle wrapped objects: {gapAnalysis: [...]} or {components: [...]} etc.
    for (const key of ['gapAnalysis', 'components', 'gaps', 'items', 'results', 'data']) {
      if (parsed[key] && Array.isArray(parsed[key])) return parsed[key];
    }
    return [];
  } catch (e) {
    return [];
  }
}

function buildGapListFromMappings(
  scometMapping: string,
  earMapping: string,
  jurisdictions: string[]
): ICPGap[] {
  let scometComponents: any[] = [];
  let earComponents: any[] = [];

  try {
    const s = JSON.parse(cleanJsonResponse(scometMapping));
    scometComponents = s.components || (Array.isArray(s) ? s : []);
  } catch (e) {}

  try {
    const e = JSON.parse(cleanJsonResponse(earMapping));
    earComponents = e.components || (Array.isArray(e) ? e : []);
  } catch (e) {}

  const statusRank: Record<string, number> = { Missing: 0, Partial: 1, Present: 2 };

  return ICP_COMPONENTS.map(compName => {
    const sc = scometComponents.find((c: any) => c.component === compName);
    const ec = earComponents.find((c: any) => c.component === compName);

    const scStatus = (sc?.status || 'Missing') as 'Present' | 'Partial' | 'Missing';
    const ecStatus = (ec?.status || 'Missing') as 'Present' | 'Partial' | 'Missing';
    const worstStatus: 'Present' | 'Partial' | 'Missing' =
      statusRank[scStatus] <= statusRank[ecStatus] ? scStatus : ecStatus;

    let jurisdiction = 'Both';
    if (jurisdictions.includes('SCOMET_INDIA') && !jurisdictions.includes('EAR_US')) {
      jurisdiction = 'SCOMET';
    } else if (jurisdictions.includes('EAR_US') && !jurisdictions.includes('SCOMET_INDIA')) {
      jurisdiction = 'EAR';
    } else {
      // Both jurisdictions selected — derive from component-specific rules
      // Components where the gap is predominantly EAR-specific when SCOMET is partially/fully addressed
      const earSpecificComponents = [
        'Technology Transfer & Deemed Export Controls',
        'Sanctions & Entity List Screening',
      ];
      // Components where the gap is predominantly SCOMET-specific (rare — usually both)
      const scometSpecificComponents: string[] = [];

      if (earSpecificComponents.includes(compName)) {
        // Only assign EAR if SCOMET status is better than EAR status
        if (statusRank[scStatus] > statusRank[ecStatus]) jurisdiction = 'EAR';
        else jurisdiction = 'Both';
      } else if (scometSpecificComponents.includes(compName)) {
        if (statusRank[ecStatus] > statusRank[scStatus]) jurisdiction = 'SCOMET';
        else jurisdiction = 'Both';
      } else if (scStatus === 'Present' && ecStatus !== 'Present') {
        jurisdiction = 'EAR';   // SCOMET satisfied, EAR gap only
      } else if (ecStatus === 'Present' && scStatus !== 'Present') {
        jurisdiction = 'SCOMET'; // EAR satisfied, SCOMET gap only
      }
      // else: both have gaps or both Present → keep 'Both'
    }

    const criticalComponents = [
      'License Determination Procedures',
      'Customer & End-User Screening',
      'Product Classification Procedures',
      'Sanctions & Entity List Screening'
    ];
    const priority: 'P1' | 'P2' | 'P3' =
      (worstStatus === 'Missing' || worstStatus === 'Partial') && criticalComponents.includes(compName) ? 'P1' :
      worstStatus === 'Missing' ? 'P2' :
      worstStatus === 'Partial' ? 'P2' : 'P3';

    const gapParts: string[] = [];
    if (sc?.gapDescription && sc.gapDescription !== 'Fully compliant') gapParts.push(`SCOMET: ${sc.gapDescription}`);
    if (ec?.gapDescription && ec.gapDescription !== 'Fully compliant') gapParts.push(`EAR: ${ec.gapDescription}`);
    const gapDescription = gapParts.length > 0
      ? gapParts.join(' | ')
      : worstStatus === 'Present'
        ? 'Fully compliant under both assessed jurisdictions.'
        : 'Component not found in the provided ICP.';

    const citations = [sc?.citation, ec?.citation]
      .filter((c: string) => c && c !== 'N/A')
      .join('; ');

    return {
      component: compName,
      status: worstStatus,
      jurisdiction,
      priority,
      gapDescription,
      citation: citations || 'N/A',
      evidence: sc?.evidence || ec?.evidence || undefined
    };
  });
}

export async function runIcpReview(run: Run, input: IcpInput): Promise<ICPResult> {
  const { jurisdictions, partial: partialData } = input;
  const icpText = input.icpText.trim() || 'No ICP provided';

  // Step 1: Extract ICP structure
  let extractedStructure: any;
  let structureString: string;
  if (partialData && partialData.lastCompletedStep >= 1 && partialData.extractedStructure) {
    run.progress('Extracting ICP structure...');
    extractedStructure = partialData.extractedStructure;
    structureString = partialData.structureString!;
  } else {
    run.progress('Extracting ICP structure...');
    const step1System = `${GLOBAL_SYSTEM_PROMPT}\n\n${ICP_CHAIN.step1_extractStructure.replace('{{text}}', '')}`;
    const step1Response = await callModel(run, { system: step1System, user: icpText, temperature: 0.0, json: true });
    try {
      extractedStructure = JSON.parse(step1Response);
    } catch (e) {
      extractedStructure = { raw: step1Response };
    }
    structureString = JSON.stringify(extractedStructure);
    run.partial({ lastCompletedStep: 1, extractedStructure, structureString });
  }

  // Step 2: Map against SCOMET requirements
  let scometMapping = 'Not evaluated (SCOMET not selected)';
  let allChunks: any[] = [];
  if (partialData && partialData.lastCompletedStep >= 2 && partialData.allChunks && partialData.allChunks.length > 0) {
    run.progress('Mapping against SCOMET requirements...');
    scometMapping = partialData.scometMapping ?? 'Not evaluated (SCOMET not selected)';
    allChunks = [...(partialData.allChunks ?? [])];
  } else if (jurisdictions.includes('SCOMET_INDIA')) {
    run.progress('Mapping against SCOMET requirements...');
    const scometIcpQuery = `SCOMET India DGFT export control program ICP requirements: management commitment policy statement export control officer appointment SCOMET list Category 8A 6A 3A product classification procedures customer end-user screening transaction red flag review license determination recordkeeping 5 years employee training audit monitoring violation reporting escalation third-party intermediary controls technology transfer deemed export sanctions entity list screening DGFT Foreign Trade Policy`;    
    const scometChunks = await searchRules(run, { textForMeaning: scometIcpQuery, words: scometIcpQuery, jurisdictions: ['SCOMET_INDIA'], count: 7 });
    allChunks = [...allChunks, ...scometChunks];
    const scometContext = formatRules(scometChunks);
    
    const step2System = `${GLOBAL_SYSTEM_PROMPT}\n\n${ICP_CHAIN.step2_mapScomet.replace('{{icp_structure}}', () => structureString).replace('{{scomet_context}}', '')}`;
    scometMapping = await callModel(run, { system: step2System, user: 'Map against SCOMET', context: scometContext, temperature: 0.0, json: true });
    run.partial({ lastCompletedStep: 2, extractedStructure, structureString, scometMapping, allChunks: [...allChunks] });
  }

  // Step 3: Map against EAR requirements
  let earMapping = 'Not evaluated (EAR not selected)';
  if (partialData && partialData.lastCompletedStep >= 3 && partialData.allChunks && partialData.allChunks.length > 0) {
    run.progress('Mapping against EAR requirements...');
    earMapping = partialData.earMapping ?? 'Not evaluated (EAR not selected)';
    allChunks = [...(partialData.allChunks ?? allChunks)];
  } else if (jurisdictions.includes('EAR_US')) {
    run.progress('Mapping against EAR requirements...');
    const earIcpQuery = `US EAR BIS export compliance program ICP requirements: management commitment export control officer ECCN classification denied party screening license determination EAR99 recordkeeping 5 years training audit monitoring violation reporting deemed export technology transfer OFAC sanctions Consolidated Screening List Part 744 Part 764 15 CFR Bureau of Industry Security`;    
    const earChunks = await searchRules(run, { textForMeaning: earIcpQuery, words: earIcpQuery, jurisdictions: ['EAR_US'], count: 7 });
    allChunks = [...allChunks, ...earChunks];
    const earContext = formatRules(earChunks);
    
    const step3System = `${GLOBAL_SYSTEM_PROMPT}\n\n${ICP_CHAIN.step3_mapEar.replace('{{icp_structure}}', () => structureString).replace('{{ear_context}}', '')}`;
    earMapping = await callModel(run, { system: step3System, user: 'Map against EAR', context: earContext, temperature: 0.0, json: true });
    run.partial({ lastCompletedStep: 3, extractedStructure, structureString, scometMapping, earMapping, allChunks: [...allChunks] });
  }

  // Step 4: Identify gaps — pass mappings as context, NOT embedded in system prompt
  let gapList: ICPGap[];
  if (partialData && partialData.lastCompletedStep >= 4 && partialData.gapList) {
    run.progress('Identifying compliance gaps...');
    gapList = partialData.gapList;
  } else {
    run.progress('Identifying compliance gaps...');
    const step4PromptBase = ICP_CHAIN.step4_identifyGaps
      .replace('{{scomet_mapping}}', '')
      .replace('{{ear_mapping}}', '');
    const step4System = `${GLOBAL_SYSTEM_PROMPT}\n\n${step4PromptBase}`;
    const step4Context = `SCOMET MAPPING:\n${scometMapping}\n\nEAR MAPPING:\n${earMapping}`;
    const step4Response = await callModel(run, { system: step4System, user: 'Evaluate ALL 14 standard ICP components and return all of them in the output, including Present components.', context: step4Context, temperature: 0.0, json: true });

    gapList = parseArrayResponse(step4Response);

    // Robust fallback: if step 4 returns fewer than 14, build directly from step 2/3 outputs
    if (gapList.length < 14) {
      gapList = buildGapListFromMappings(scometMapping, earMapping, jurisdictions);
    }

    // Safety net: ensure all 14 canonical names are represented
    const existingComponents = new Set(gapList.map(g => g.component));
    for (const comp of ICP_COMPONENTS) {
      if (!existingComponents.has(comp)) {
        gapList.push({
          component: comp,
          status: 'Missing',
          jurisdiction: jurisdictions.length > 1 ? 'Both' : (jurisdictions[0] === 'SCOMET_INDIA' ? 'SCOMET' : 'EAR'),
          priority: 'P2',
          gapDescription: 'Component not evaluated — insufficient regulatory context retrieved.',
          citation: 'N/A'
        });
      }
    }
    run.partial({ lastCompletedStep: 4, extractedStructure, structureString, scometMapping, earMapping, allChunks: [...allChunks], gapList: [...gapList] });
  }

  // Step 5: Generate SOP text — pass gapList as context
  let gapListWithSop: ICPGap[];
  if (partialData && partialData.lastCompletedStep >= 5 && partialData.gapListWithSop) {
    run.progress('Generating SOP language...');
    gapListWithSop = partialData.gapListWithSop;
  } else {
    run.progress('Generating SOP language...');
    const step5PromptBase = ICP_CHAIN.step5_generateSop.replace('{{gaps}}', '');
    const step5System = `${GLOBAL_SYSTEM_PROMPT}\n\n${step5PromptBase}`;
    const step5Response = await callModel(run, { system: step5System, user: 'Add sopText to every item in the gap list. Return the complete array with all 14 items.', context: JSON.stringify(gapList), temperature: 0.0, json: true });

    gapListWithSop = gapList; // default: keep existing if step 5 fails
    const step5Parsed = parseArrayResponse(step5Response);
    if (step5Parsed.length >= 14) {
      gapListWithSop = step5Parsed;
    }
    run.partial({ lastCompletedStep: 5, extractedStructure, structureString, scometMapping, earMapping, allChunks: [...allChunks], gapList, gapListWithSop });
  }

  // Step 6: Build documentation flow — pass analysis data as context
  run.progress('Building documentation flow...');
  const step6PromptBase = ICP_CHAIN.step6_buildFlow.replace('{{analysis_data}}', '');
  const step6System = `${GLOBAL_SYSTEM_PROMPT}\n\n${step6PromptBase}`;
  const step6Response = await callModel(run, { system: step6System, user: 'Build the recommended documentation flow based on the gap analysis.', context: JSON.stringify(gapListWithSop), temperature: 0.1, json: true });

  let docFlow: DocFlowStep[] = parseArrayResponse(step6Response);
  run.partial({ lastCompletedStep: 6, extractedStructure, structureString, scometMapping, earMapping, allChunks: [...allChunks], gapList, gapListWithSop });

  // Calculate scores
  const overallScore = calculateScore(gapListWithSop);
  const scometScore = calculateScore(gapListWithSop, 'SCOMET');
  const earScore = calculateScore(gapListWithSop, 'EAR');

  return {
    gapAnalysis: gapListWithSop,
    docFlow,
    overallScore,
    scometScore,
    earScore,
    chunksUsed: allChunks
  };
}
