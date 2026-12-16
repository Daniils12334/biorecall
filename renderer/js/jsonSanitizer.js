/**
 * Sanitizes raw LLM-generated JSON before JSON.parse().
 *
 * Handles:
 * - Markdown code fences (```json ... ```) and surrounding commentary text
 * - Unescaped single backslashes in LaTeX commands inside JSON strings,
 *   including collisions with valid JSON escapes (\t -> \text, \b -> \beta,
 *   \f -> \frac, \r -> \rightarrow, \n -> \neq / \nu)
 * - Trailing commas before `]` or `}`
 * - Accepting either a standalone questions array `[...]` or a full deck `{...}`
 */

const AMBIGUOUS_LATEX_PREFIXES = new RegExp(
  '^(?:' +
    // \b...
    'beta|bar|binom|begin|big|Big|bigg|Bigg|boldsymbol|bullet|bot|bowtie' +
    // \f...
    '|frac|forall|flat|frown' +
    // \n...
    '|neq|ne|nu|nabla|neg|not|ni|nexists|notin|natural' +
    // \r...
    '|rightarrow|Rightarrow|rightleftharpoons|rho|rangle|rceil|rfloor|rm|ref' +
    // \t...
    '|text|textbf|textit|textrm|texttt|times|theta|Theta|tau|to|tilde|triangle|top|tan|tanh' +
  ')(?![a-zA-Z])'
);

function stripFencesAndProse(raw, fixes) {
  let text = String(raw ?? '').trim();

  const fenceMatch = text.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
    fixes.push('Removed Markdown code fences');
  }

  const firstObj = text.indexOf('{');
  const firstArr = text.indexOf('[');
  let start = -1;
  let expectedEndChar = '';

  if (firstObj !== -1 && (firstArr === -1 || firstObj < firstArr)) {
    start = firstObj;
    expectedEndChar = '}';
  } else if (firstArr !== -1) {
    start = firstArr;
    expectedEndChar = ']';
  }

  if (start > 0) {
    text = text.slice(start);
    fixes.push('Trimmed leading text outside JSON');
  }

  if (expectedEndChar) {
    const end = text.lastIndexOf(expectedEndChar);
    if (end !== -1 && end < text.length - 1) {
      text = text.slice(0, end + 1);
      fixes.push('Trimmed trailing text outside JSON');
    }
  }

  return text;
}

function escapeLatexBackslashesInStrings(jsonText, fixes) {
  let out = '';
  let inString = false;
  let fixedCount = 0;

  for (let i = 0; i < jsonText.length; i += 1) {
    const ch = jsonText[i];

    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      continue;
    }

    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }

    if (ch !== '\\') {
      out += ch;
      continue;
    }

    const next = jsonText[i + 1];
    if (next === undefined) {
      out += '\\\\';
      fixedCount += 1;
      continue;
    }

    if (next === '\\' || next === '"' || next === '/') {
      out += ch + next;
      i += 1;
      continue;
    }

    if (next === 'u' && /^[0-9a-fA-F]{4}/.test(jsonText.slice(i + 2, i + 6))) {
      out += jsonText.slice(i, i + 6);
      i += 5;
      continue;
    }

    if (next === 'b' || next === 'f' || next === 'n' || next === 'r' || next === 't') {
      const lookahead = jsonText.slice(i + 1, i + 24);
      if (AMBIGUOUS_LATEX_PREFIXES.test(lookahead)) {
        out += '\\\\';
        fixedCount += 1;
        continue;
      }
      out += ch + next;
      i += 1;
      continue;
    }

    out += '\\\\';
    fixedCount += 1;
  }

  if (fixedCount > 0) {
    fixes.push(`Auto-escaped ${fixedCount} LaTeX backslash${fixedCount === 1 ? '' : 'es'}`);
  }

  return out;
}

function stripTrailingCommas(jsonText, fixes) {
  let removed = 0;
  const cleaned = jsonText.replace(/,(\s*[}\]])/g, (_m, closing) => {
    removed += 1;
    return closing;
  });

  if (removed > 0) {
    fixes.push(`Removed ${removed} trailing comma${removed === 1 ? '' : 's'}`);
  }
  return cleaned;
}

function validateQuestions(rawList) {
  const valid = [];
  const warnings = [];

  rawList.forEach((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      warnings.push(`Item #${index + 1} skipped: not an object.`);
      return;
    }

    const questionText = String(item.question ?? '').trim();
    if (!questionText) {
      warnings.push(`Item #${index + 1} skipped: missing "question" text.`);
      return;
    }

    const options = Array.isArray(item.options)
      ? item.options.map((o) => String(o).trim()).filter(Boolean)
      : [];

    let requestedType = 'open';
    if (item.type === 'mcq') requestedType = 'mcq';
    else if (item.type === 'checkbox') requestedType = 'checkbox';

    const effectiveType =
      (requestedType === 'mcq' || requestedType === 'checkbox') && options.length > 0
        ? requestedType
        : 'open';

    if ((requestedType === 'mcq' || requestedType === 'checkbox') && options.length === 0) {
      warnings.push(`Item #${index + 1}: ${requestedType.toUpperCase()} without options converted to "open".`);
    }

    let answer;
    if (effectiveType === 'checkbox') {
      if (Array.isArray(item.answer)) {
        answer = item.answer.map((a) => String(a).trim()).filter(Boolean);
      } else if (typeof item.answer === 'string' && item.answer.trim()) {
        answer = [item.answer.trim()];
      } else {
        answer = [];
      }
    } else {
      answer = Array.isArray(item.answer)
        ? item.answer.map((a) => String(a).trim()).filter(Boolean).join(', ')
        : String(item.answer ?? '').trim();
    }

    valid.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : undefined,
      type: effectiveType,
      tags: Array.isArray(item.tags) ? item.tags.map((t) => String(t).trim()).filter(Boolean) : [],
      question: questionText,
      options: effectiveType === 'open' ? [] : options,
      answer,
      explanation: String(item.explanation ?? '').trim(),
      image: typeof item.image === 'string' && item.image.trim() ? item.image.trim() : null,
      difficulty: Number.isInteger(Number(item.difficulty)) ? Number(item.difficulty) : 2,
    });
  });

  return { valid, warnings };
}

export function sanitizeAndParseDeckInput(rawText) {
  const trimmed = String(rawText ?? '').trim();
  if (!trimmed) {
    return { ok: false, empty: true, questions: [], deckMeta: null, fixes: [], warnings: [], error: null };
  }

  const fixes = [];
  let candidate = stripFencesAndProse(trimmed, fixes);
  candidate = escapeLatexBackslashesInStrings(candidate, fixes);
  candidate = stripTrailingCommas(candidate, fixes);

  let parsed;
  try {
    parsed = JSON.parse(candidate);
  } catch (err) {
    return {
      ok: false,
      empty: false,
      questions: [],
      deckMeta: null,
      fixes,
      warnings: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }

  let rawQuestions = [];
  let deckMeta = null;

  if (Array.isArray(parsed)) {
    rawQuestions = parsed;
  } else if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.questions)) {
      rawQuestions = parsed.questions;
      deckMeta = {
        deck_id: typeof parsed.deck_id === 'string' ? parsed.deck_id.trim() : '',
        subject: typeof parsed.subject === 'string' ? parsed.subject.trim() : '',
        title: typeof parsed.title === 'string' ? parsed.title.trim() : '',
      };
    } else if (typeof parsed.question === 'string') {
      rawQuestions = [parsed];
    } else {
      return {
        ok: false,
        empty: false,
        questions: [],
        deckMeta: null,
        fixes,
        warnings: [],
        error: 'JSON object must contain a "questions" array (or be a single question object).',
      };
    }
  } else {
    return {
      ok: false,
      empty: false,
      questions: [],
      deckMeta: null,
      fixes,
      warnings: [],
      error: 'Root JSON value must be an array [...] or object {...}.',
    };
  }

  const { valid, warnings } = validateQuestions(rawQuestions);

  if (valid.length === 0) {
    return {
      ok: false,
      empty: false,
      questions: [],
      deckMeta,
      fixes,
      warnings,
      error: 'No valid questions found (each question requires a non-empty "question" field).',
    };
  }

  return {
    ok: true,
    empty: false,
    questions: valid,
    deckMeta,
    fixes,
    warnings,
    error: null,
  };
}