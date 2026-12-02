/**
 * The RAG tool. Returns the top-k chunks with enough metadata for the model to
 * cite them as [Title p.N]. The system prompt tells the model to cite.
 */
import { z } from 'zod';
import { RagSearchService } from '../../rag/rag-search.service';
import { defineTool, ToolDefinition } from '../tool.types';

export function searchDocsTool(search: RagSearchService): ToolDefinition {
  return defineTool({
    name: 'search_docs',
    kind: 'read',
    description: 'Semantic search over the business\'s uploaded documents (price lists, SOPs, warranty terms, policies). Use for any question about policies, prices, procedures or anything that would be written down. Returns passages with document title and page; cite them as [Title p.N].',
    inputSchema: z.object({
      query: z.string().min(2).describe('Natural-language search query'),
      k: z.number().int().min(1).max(10).optional().describe('How many passages to return (default 5)'),
    }),
    run: async ({ query, k }) => {
      const hits = await search.search(query, k ?? 5);
      if (hits.length === 0) return { results: [], note: 'No documents matched. There may be no READY documents uploaded yet.' };
      return {
        results: hits.map((h) => ({ documentTitle: h.documentTitle, page: h.page, score: Number(h.score.toFixed(3)), text: h.text })),
      };
    },
  });
}
