import type { CallToolResult } from '@modelcontextprotocol/client';
import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps';
import { describe, type TextInsights } from '../insights.ts';
import { barPercent, formatCount, formatReadingTime } from './format.ts';

/**
 * The view of analyze_text. The host loads it in a sandboxed iframe and talks to it over postMessage through `App`:
 * it sends the tool's input and result, and its theme; the view can call the server's tools, update what the model
 * knows and post a message to the chat. Everything shown is set with textContent, never as HTML.
 */

function element<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`The view has no ${selector}.`);
  return found;
}

const main = element<HTMLElement>('main');
const status = element<HTMLParagraphElement>('#status');
const topWords = element<HTMLOListElement>('#top-words');
const topWordsEmpty = element<HTMLParagraphElement>('#top-words-empty');
const textarea = element<HTMLTextAreaElement>('#text');
const length = element<HTMLSpanElement>('#length');
const analyzeButton = element<HTMLButtonElement>('#analyze');
const shareButton = element<HTMLButtonElement>('#share');
const errorBox = element<HTMLParagraphElement>('#error');
const displayModeButton = element<HTMLButtonElement>('#display-mode');

/** The host's language, for numbers; the text's own language, from the tool input, for the analysis. */
let uiLocale: string | undefined;
let textLocale: string | undefined;
let latest: TextInsights | undefined;
let displayMode: McpUiHostContext['displayMode'];

const app = new App({ name: 'Text insights', version: '0.1.0' }, {}, { autoResize: true });

function applyHostContext(context: McpUiHostContext): void {
  if (context.theme) applyDocumentTheme(context.theme);
  if (context.styles?.variables) applyHostStyleVariables(context.styles.variables);
  if (context.styles?.css?.fonts) applyHostFonts(context.styles.css.fonts);
  if (context.safeAreaInsets) {
    const { top, right, bottom, left } = context.safeAreaInsets;
    main.style.padding = `max(var(--space), ${top}px) max(var(--space), ${right}px) max(var(--space), ${bottom}px) max(var(--space), ${left}px)`;
  }
  if (context.locale) {
    uiLocale = context.locale;
    document.documentElement.lang = context.locale;
    if (latest) render(latest);
  }
  if (context.displayMode) displayMode = context.displayMode;
  const modes = context.availableDisplayModes ?? app.getHostContext()?.availableDisplayModes ?? [];
  displayModeButton.hidden = !modes.includes('fullscreen');
  displayModeButton.textContent = displayMode === 'fullscreen' ? 'Exit full screen' : 'Full screen';
}

function setBusy(busy: boolean, message?: string): void {
  main.setAttribute('aria-busy', String(busy));
  analyzeButton.disabled = busy;
  if (message) status.textContent = message;
}

function showError(message: string | undefined): void {
  errorBox.hidden = !message;
  errorBox.textContent = message ?? '';
}

function render(insights: TextInsights): void {
  latest = insights;
  for (const cell of document.querySelectorAll<HTMLElement>('[data-stat]')) {
    const key = cell.dataset.stat as keyof TextInsights;
    cell.textContent = key === 'readingSeconds' ? formatReadingTime(insights.readingSeconds, uiLocale) : formatCount(Number(insights[key]), uiLocale);
  }
  const max = Math.max(0, ...insights.topWords.map(({ count }) => count));
  topWords.replaceChildren(
    ...insights.topWords.map(({ word, count }) => {
      const item = document.createElement('li');
      item.className = 'bar';
      const label = document.createElement('span');
      label.className = 'bar-word';
      label.textContent = word;
      label.title = word;
      const track = document.createElement('span');
      track.className = 'bar-track';
      track.setAttribute('aria-hidden', 'true');
      const fill = document.createElement('span');
      fill.className = 'bar-fill';
      fill.style.width = `${barPercent(count, max)}%`;
      track.append(fill);
      const value = document.createElement('span');
      value.className = 'bar-count';
      value.textContent = formatCount(count, uiLocale);
      item.append(label, track, value);
      return item;
    }),
  );
  topWordsEmpty.hidden = insights.topWords.length > 0;
  shareButton.disabled = false;
}

/** @param source where the text came from, for the status line */
function showResult(result: CallToolResult, source: 'conversation' | 'editor'): void {
  if (result.isError) {
    const text = result.content.find((block) => block.type === 'text');
    showError(text && 'text' in text ? text.text : 'The analysis failed.');
    setBusy(false, 'The analysis failed.');
    return;
  }
  showError(undefined);
  render(result.structuredContent as unknown as TextInsights);
  setBusy(false, source === 'conversation' ? 'The text from the conversation.' : 'Your edited text.');
}

function updateLength(): void {
  length.textContent = `${formatCount([...new Intl.Segmenter(textLocale).segment(textarea.value)].length, uiLocale)} characters`;
}

// Handlers go in before connect(): the host may send the tool input and result as soon as the handshake ends.
app.ontoolinputpartial = () => setBusy(true, 'Receiving the text…');
app.ontoolinput = ({ arguments: args }) => {
  const text = typeof args?.text === 'string' ? args.text : '';
  textLocale = typeof args?.locale === 'string' ? args.locale : undefined;
  textarea.value = text;
  updateLength();
  setBusy(true, `Analyzing ${formatCount(text.length, uiLocale)} characters…`);
};
app.ontoolresult = (result) => showResult(result, 'conversation');
app.ontoolcancelled = ({ reason }) => setBusy(false, reason ? `The analysis was cancelled: ${reason}` : 'The analysis was cancelled.');
app.onhostcontextchanged = (context) => applyHostContext(context);
app.onteardown = async () => ({});
app.onerror = (error) => console.error(error);

// Sandboxed iframes may not allow form submission, so the editor is not a form: a button and Ctrl/Cmd+Enter run it.
async function analyze(): Promise<void> {
  const text = textarea.value;
  setBusy(true, `Analyzing ${formatCount(text.length, uiLocale)} characters…`);
  showError(undefined);
  try {
    const result = await app.callServerTool({ name: 'analyze_text', arguments: { text, ...(textLocale ? { locale: textLocale } : {}) } });
    showResult(result, 'editor');
    // The model saw only the first result; tell it what the user is looking at now, for the next turn.
    if (!result.isError && latest && app.getHostCapabilities()?.updateModelContext) {
      await app.updateModelContext({
        content: [{ type: 'text', text: `The user edited the text in the Text insights view and analyzed it again: ${describe(latest)}` }],
      });
    }
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
    setBusy(false, 'The analysis failed.');
  }
}

analyzeButton.addEventListener('click', () => void analyze());
textarea.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !analyzeButton.disabled) {
    event.preventDefault();
    void analyze();
  }
});

textarea.addEventListener('input', updateLength);

shareButton.addEventListener('click', async () => {
  if (!latest) return;
  shareButton.disabled = true;
  const { isError } = await app.sendMessage({
    role: 'user',
    content: [{ type: 'text', text: `Here is what the Text insights view shows: ${describe(latest)}` }],
  });
  if (isError) showError('The host did not accept the message.');
  shareButton.disabled = false;
});

displayModeButton.addEventListener('click', async () => {
  const { mode } = await app.requestDisplayMode({ mode: displayMode === 'fullscreen' ? 'inline' : 'fullscreen' });
  applyHostContext({ displayMode: mode });
});

await app.connect();
const context = app.getHostContext();
if (context) applyHostContext(context);
shareButton.hidden = !app.getHostCapabilities()?.message;
shareButton.disabled = true;
updateLength();
