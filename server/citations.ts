import type { RuleChunk } from '../shared/types.js';

/** Documents a text cites that the model was never given. */
export function sourcesNotFound(text: string, chunks: Pick<RuleChunk, 'document_name'>[], earlierAnalysis = ''): string[] {
  const cited = [...text.matchAll(/Source:\s*([^|,;\]\n]+)/g)].map(m => m[1].trim());
  return [...new Set(cited)].filter(name =>
    !chunks.some(c => c.document_name === name)
    && !/uploaded|\.(pdf|docx?|txt)$/i.test(name) // the visitor's own file
    && !earlierAnalysis.includes(name));
}

/**
 * The general instructions list every document in the library, so the model could
 * cite one it was not shown. This tells it which ones it has.
 */
export const onlyTheseDocuments = (chunks: Pick<RuleChunk, 'document_name'>[]) => {
  const given = [...new Set(chunks.map(c => c.document_name))].join(', ');
  return `\n\nDOCUMENTS FOUND FOR THIS QUESTION: ${given}. Cite only these rule documents. The longer list of valid names above only shows how names are spelled.`;
};
