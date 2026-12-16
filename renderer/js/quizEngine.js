/**
 * Core quiz generation, shuffling, mastery progression, and session statistics.
 */

export function getMasteryLevel(progressEntry) {
  const lvl = progressEntry?.mastery_level;
  if (lvl === 2) return 2;
  if (lvl === 1) return 1;
  return 0;
}

export function computeDeckStats(deck, progress) {
  const total = deck.questions.length;
  let mastered = 0;
  let learning = 0;
  let unseen = 0;

  for (const q of deck.questions) {
    const level = getMasteryLevel(progress[q.id]);
    if (level === 2) mastered += 1;
    else if (level === 1) learning += 1;
    else unseen += 1;
  }

  const percentMastered = total > 0 ? Math.round((mastered / total) * 100) : 0;
  return { total, mastered, learning, unseen, percentMastered };
}

export function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function buildFilteredPool(decks, selectedDeckIds, progress, config) {
  const pool = [];

  for (const deck of decks) {
    if (!selectedDeckIds.has(deck.deck_id)) continue;

    for (const question of deck.questions) {
      const hasOptions = Array.isArray(question.options) && question.options.length > 0;
      let effectiveType = 'open';
      if (question.type === 'mcq' && hasOptions) effectiveType = 'mcq';
      else if (question.type === 'checkbox' && hasOptions) effectiveType = 'checkbox';

      if (config.type !== 'both' && config.type !== 'all' && config.type !== effectiveType) {
        continue;
      }

      const mastery = getMasteryLevel(progress[question.id]);
      if (config.mode === 'weak' && mastery >= 2) continue;
      if (config.mode === 'new' && mastery !== 0) continue;

      pool.push({
        deckId: deck.deck_id,
        deckTitle: deck.title,
        subject: deck.subject,
        question: { ...question, type: effectiveType },
      });
    }
  }

  return pool;
}

export function createQuizSession(matchedItems, config) {
  let ordered = shuffleArray(matchedItems);

  if (config.limit !== 'all') {
    const cap = Number(config.limit);
    if (Number.isFinite(cap) && cap > 0) {
      ordered = ordered.slice(0, cap);
    }
  }

  return {
    queue: ordered,
    index: 0,
    initialTotal: ordered.length,
    requeueMissed: Boolean(config.requeueMissed),
    startedAt: Date.now(),
    finishedAt: null,
    totalGraded: 0,
    correctGraded: 0,
    wrongGraded: 0,
    missedItems: new Map(),
    requeuedIds: new Set(),
  };
}

export function resolveCorrectMcqIndex(question) {
  const options = question.options || [];
  if (options.length === 0) return -1;

  const ansRaw = String(question.answer ?? '').trim();
  if (!ansRaw) return -1;

  const lowerAns = ansRaw.toLowerCase();
  const exactIdx = options.findIndex((opt) => opt.trim().toLowerCase() === lowerAns);
  if (exactIdx !== -1) return exactIdx;

  if (/^[A-Da-d]$/.test(ansRaw)) {
    const idx = ansRaw.toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) return idx;
  }
  if (/^[1-9]$/.test(ansRaw)) {
    const idx = Number(ansRaw) - 1;
    if (idx >= 0 && idx < options.length) return idx;
  }

  return options.findIndex((opt) => {
    const cleanOpt = opt.trim().toLowerCase();
    return lowerAns.startsWith(cleanOpt) || cleanOpt.startsWith(lowerAns);
  });
}

export function resolveCorrectCheckboxIndices(question) {
  const options = question.options || [];
  const indices = new Set();
  if (options.length === 0) return indices;

  const answers = Array.isArray(question.answer)
    ? question.answer
    : typeof question.answer === 'string' && question.answer.trim()
      ? [question.answer.trim()]
      : [];

  for (const rawItem of answers) {
    const idx = resolveCorrectMcqIndex({ options, answer: rawItem });
    if (idx !== -1) indices.add(idx);
  }

  return indices;
}

export function isCheckboxSelectionExact(selectedSet, correctSet) {
  if (correctSet.size === 0) return false;
  if (selectedSet.size !== correctSet.size) return false;
  for (const idx of correctSet) {
    if (!selectedSet.has(idx)) return false;
  }
  return true;
}

export function recordCardOutcome(session, progress, outcome, { explicitMaster = false } = {}) {
  const currentItem = session.queue[session.index];
  if (!currentItem) return null;

  const qId = currentItem.question.id;
  const prev = progress[qId] || {
    attempts: 0,
    correct: 0,
    wrong: 0,
    mastery_level: 0,
    streak: 0,
    last_seen: null,
  };

  const nextEntry = {
    attempts: (prev.attempts || 0) + 1,
    correct: prev.correct || 0,
    wrong: prev.wrong || 0,
    streak: prev.streak || 0,
    mastery_level: getMasteryLevel(prev),
    last_seen: new Date().toISOString(),
  };

  session.totalGraded += 1;

  if (outcome === 'again') {
    nextEntry.wrong += 1;
    nextEntry.streak = 0;
    nextEntry.mastery_level = 1;

    session.wrongGraded += 1;
    session.missedItems.set(qId, currentItem);

    if (session.requeueMissed && !session.requeuedIds.has(qId)) {
      session.requeuedIds.add(qId);
      session.queue.push(currentItem);
    }
  } else {
    nextEntry.correct += 1;
    nextEntry.streak += 1;

    if (explicitMaster || nextEntry.streak >= 2) {
      nextEntry.mastery_level = 2;
    } else {
      nextEntry.mastery_level = Math.max(nextEntry.mastery_level, 1);
    }

    session.correctGraded += 1;
  }

  progress[qId] = nextEntry;
  session.index += 1;

  const isDone = session.index >= session.queue.length;
  if (isDone) {
    session.finishedAt = Date.now();
  }

  return { entry: nextEntry, isDone };
}

export function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function computeSessionSummary(session) {
  const end = session.finishedAt || Date.now();
  const durationMs = end - session.startedAt;
  const accuracy =
    session.totalGraded > 0
      ? Math.round((session.correctGraded / session.totalGraded) * 100)
      : 0;

  return {
    accuracy,
    durationFormatted: formatDuration(durationMs),
    correctCount: session.correctGraded,
    missedCount: session.wrongGraded,
    missedList: Array.from(session.missedItems.values()),
  };
}