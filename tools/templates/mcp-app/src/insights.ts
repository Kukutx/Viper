/** The analysis behind the example tool: plain functions with no MCP in them, so they are easy to test and to replace. */

export interface WordCount {
  word: string;
  count: number;
}

export interface TextInsights {
  characters: number;
  words: number;
  sentences: number;
  lines: number;
  readingSeconds: number;
  topWords: WordCount[];
}

/** Words per minute of an average silent reader; Intl.Segmenter splits Chinese and Japanese into words of similar weight. */
const WORDS_PER_MINUTE = 230;
const TOP_WORDS = 8;

export function isLocale(tag: string): boolean {
  try {
    return Intl.getCanonicalLocales(tag).length === 1;
  } catch {
    return false;
  }
}

/**
 * Counts by Unicode rules rather than by spaces: characters are grapheme clusters (an emoji or an accented letter is
 * one), and words and sentences come from Intl.Segmenter, so text without spaces between words counts correctly.
 * The most frequent words leave out one-character words and numbers, which are mostly particles and figures.
 */
export function textInsights(text: string, locale?: string): TextInsights {
  const segment = (granularity: 'grapheme' | 'word' | 'sentence') => [...new Intl.Segmenter(locale, { granularity }).segment(text)];
  const words = segment('word').filter((part) => part.isWordLike);

  const counts = new Map<string, number>();
  for (const { segment: word } of words) {
    const key = word.toLocaleLowerCase(locale);
    if ([...new Intl.Segmenter(locale, { granularity: 'grapheme' }).segment(key)].length < 2 || /^\p{N}+$/u.test(key)) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  // Map keeps insertion order and the sort is stable, so equal counts stay in the order the words first appear.
  const topWords = [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP_WORDS)
    .map(([word, count]) => ({ word, count }));

  return {
    characters: segment('grapheme').length,
    words: words.length,
    sentences: segment('sentence').filter((part) => part.segment.trim() !== '').length,
    lines: text === '' ? 0 : text.split(/\r\n|\r|\n/).length,
    readingSeconds: Math.round((words.length / WORDS_PER_MINUTE) * 60),
    topWords,
  };
}

/** One readable sentence, for hosts that show the text of a tool result rather than its view. */
export function describe(insights: TextInsights, locale?: string): string {
  const number = new Intl.NumberFormat(locale);
  const count = (value: number, noun: string) => `${number.format(value)} ${noun}${value === 1 ? '' : 's'}`;
  const counts = [
    count(insights.characters, 'character'),
    count(insights.words, 'word'),
    count(insights.sentences, 'sentence'),
  ].join(', ');
  const reading =
    insights.words === 0
      ? 'nothing to read'
      : insights.readingSeconds < 60
        ? 'under a minute to read'
        : `about ${count(Math.round(insights.readingSeconds / 60), 'minute')} to read`;
  const top = insights.topWords.map(({ word, count: times }) => `${word} (${number.format(times)})`).join(', ');
  return `${counts} and ${count(insights.lines, 'line')}; ${reading}.${top ? ` Most frequent words: ${top}.` : ''}`;
}
