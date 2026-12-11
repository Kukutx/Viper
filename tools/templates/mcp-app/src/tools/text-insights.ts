import { readFile } from 'node:fs/promises';
import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { describe, isLocale, textInsights } from '../insights.ts';
import { DIST } from '../paths.ts';

/**
 * The example tool of the template, and its view. Two registrations tied together by one `ui://` URI: the tool names
 * the URI in `_meta.ui.resourceUri`, and the resource serves the view, one self-contained HTML file. Hosts that render
 * MCP Apps show the view next to the result; other hosts show the text content.
 */
export const VIEW_URI = 'ui://text-insights/view.html';

const VIEW_FILE = new URL('view.html', DIST);
const MAX_TEXT_LENGTH = 200_000;

const wordCount = z.object({
  word: z.string().describe('A word, lower-cased.'),
  count: z.number().int().describe('How many times it occurs.'),
});

export function registerTextInsights(server: McpServer): void {
  registerAppTool(
    server,
    'analyze_text',
    {
      title: 'Text insights',
      description:
        'Count the characters, words, sentences and lines of a text, estimate its reading time and list its most frequent words, with an interactive view where the user can edit the text and analyze it again. Works for languages written without spaces between words, such as Chinese and Japanese.',
      inputSchema: z.object({
        text: z.string().max(MAX_TEXT_LENGTH).describe('The text to analyze.'),
        locale: z
          .string()
          .refine(isLocale, 'must be a BCP 47 language tag, such as en, it or zh-CN')
          .optional()
          .describe('Language of the text, as a BCP 47 tag such as en, it or zh-CN. Improves word and sentence breaks.'),
      }),
      outputSchema: z.object({
        characters: z.number().int().describe('Characters as a reader sees them (grapheme clusters).'),
        words: z.number().int().describe('Words, by the Unicode word break rules of the language.'),
        sentences: z.number().int().describe('Sentences that contain more than white space.'),
        lines: z.number().int().describe('Lines, separated by LF, CRLF or CR.'),
        readingSeconds: z.number().int().describe('Estimated silent reading time, in seconds.'),
        topWords: z.array(wordCount).describe('The most frequent words of two characters or more, most frequent first.'),
      }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    async ({ text, locale }) => {
      const insights = textInsights(text, locale);
      return {
        content: [{ type: 'text', text: describe(insights, locale) }],
        structuredContent: { ...insights },
      };
    },
  );

  registerAppResource(
    server,
    'Text insights view',
    VIEW_URI,
    { description: 'The interactive view of analyze_text.', _meta: { ui: { prefersBorder: true } } },
    async () => ({
      contents: [{ uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: await readView() }],
    }),
  );
}

async function readView(): Promise<string> {
  try {
    return await readFile(VIEW_FILE, 'utf8');
  } catch (error) {
    throw new Error(`The view has not been built (${VIEW_FILE.pathname}). Run npm run build.`, { cause: error });
  }
}
