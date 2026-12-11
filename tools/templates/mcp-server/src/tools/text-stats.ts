import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

/** The example tool of the template. Replace it with your own; keep the shape: a pure function and its registration. */

export interface TextStats {
  characters: number;
  words: number;
  sentences: number;
  lines: number;
}

const MAX_TEXT_LENGTH = 1_000_000;

function isLocale(tag: string): boolean {
  try {
    return Intl.getCanonicalLocales(tag).length === 1;
  } catch {
    return false;
  }
}

/**
 * Counts by Unicode rules rather than by spaces: characters are grapheme clusters (an emoji or an accented letter is
 * one), and words and sentences come from Intl.Segmenter, so Chinese or Japanese text without spaces counts correctly.
 */
export function textStats(text: string, locale?: string): TextStats {
  const segment = (granularity: 'grapheme' | 'word' | 'sentence') =>
    [...new Intl.Segmenter(locale, { granularity }).segment(text)];
  return {
    characters: segment('grapheme').length,
    words: segment('word').filter((part) => part.isWordLike).length,
    sentences: segment('sentence').filter((part) => part.segment.trim() !== '').length,
    lines: text === '' ? 0 : text.split(/\r\n|\r|\n/).length,
  };
}

export function registerTextStats(server: McpServer): void {
  server.registerTool(
    'text_stats',
    {
      title: 'Text statistics',
      description:
        'Count the characters, words, sentences and lines of a text. Works for languages written without spaces between words, such as Chinese and Japanese.',
      inputSchema: z.object({
        text: z.string().max(MAX_TEXT_LENGTH).describe('The text to measure.'),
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
      }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ text, locale }) => {
      const stats = textStats(text, locale);
      return {
        content: [{ type: 'text', text: JSON.stringify(stats) }],
        structuredContent: { ...stats },
      };
    },
  );
}
