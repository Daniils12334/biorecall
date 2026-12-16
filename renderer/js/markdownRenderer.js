/**
 * Offline Markdown + KaTeX rendering pipeline.
 *
 * Strategy:
 * 1. Protect fenced/inline code blocks so `$` inside code is untouched.
 * 2. Extract LaTeX math blocks ($$...$$, \[...\], $...$, \(...\)) into
 *    collision-proof placeholders before Marked parses underscores/asterisks.
 * 3. Escape raw HTML tags for XSS safety, parse Markdown via local Marked.js,
 *    and re-inject KaTeX-rendered HTML.
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderKatexExpression(expr, displayMode) {
  const katexLib = window.katex;
  if (!katexLib) {
    return `<code>${escapeHtml(expr)}</code>`;
  }

  try {
    return katexLib.renderToString(expr.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return `<code>${escapeHtml(expr)}</code>`;
  }
}

/**
 * Configures local Marked instance with safe HTML escaping.
 */
function getMarkedParser() {
  const markedLib = window.marked;
  if (!markedLib) return null;

  if (!getMarkedParser._configured) {
    const renderer = new markedLib.Renderer();
    // Neutralize raw HTML embedded inside deck JSON
    renderer.html = (token) => escapeHtml(typeof token === 'string' ? token : token.text);
    markedLib.setOptions({
      gfm: true,
      breaks: true,
      renderer,
    });
    getMarkedParser._configured = true;
  }

  return markedLib;
}

/**
 * Renders a Markdown + LaTeX string into safe HTML.
 * @param {string} source
 * @param {{ inline?: boolean }} [opts]
 * @returns {string}
 */
export function renderMarkdown(source, { inline = false } = {}) {
  const input = String(source ?? '').trim();
  if (!input) return '';

  const codePlaceholders = [];
  const mathPlaceholders = [];

  // Step 1: Temporarily mask fenced and inline code blocks
  let working = input.replace(/(```[\s\S]*?```|`[^`\n]+`)/g, (match) => {
    const idx = codePlaceholders.length;
    codePlaceholders.push(match);
    return `@@BIORECALLCODE${idx}@@`;
  });

  const stashMath = (expr, displayMode) => {
    const idx = mathPlaceholders.length;
    mathPlaceholders.push({ expr, displayMode });
    return `@@BIORECALLMATH${idx}@@`;
  };

  // Step 2: Extract display math: $$...$$ and \[...\]
  working = working.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr) => stashMath(expr, true));
  working = working.replace(/\\\[([\s\S]+?)\\\]/g, (_m, expr) => stashMath(expr, true));

  // Step 3: Extract inline math: $...$ (avoid matching currency like "$5 and $10")
  working = working.replace(
    /(?<!\\)\$(?!\s)([^\n$]+?)(?<!\s)(?<!\\)\$/g,
    (_m, expr) => stashMath(expr, false)
  );
  working = working.replace(/\\\(([\s\S]+?)\\\)/g, (_m, expr) => stashMath(expr, false));

  // Step 4: Restore code blocks before Marked parses them
  working = working.replace(/@@BIORECALLCODE(\d+)@@/g, (_m, idx) => codePlaceholders[Number(idx)]);

  // Step 5: Parse Markdown
  const markedLib = getMarkedParser();
  let html;
  if (markedLib) {
    html = inline && typeof markedLib.parseInline === 'function'
      ? markedLib.parseInline(working)
      : markedLib.parse(working);
  } else {
    html = escapeHtml(working).replace(/\n/g, '<br>');
  }

  // Step 6: Inject rendered KaTeX fragments
  html = html.replace(/@@BIORECALLMATH(\d+)@@/g, (_m, idx) => {
    const item = mathPlaceholders[Number(idx)];
    return item ? renderKatexExpression(item.expr, item.displayMode) : '';
  });

  return html;
}