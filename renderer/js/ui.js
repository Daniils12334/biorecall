/**
 * DOM rendering & visual UI controllers (Deck Tree, Quiz Card, Summary,
 * Quick Paste Modal, Zoomable Image Lightbox, Toasts).
 */

import { t } from './i18n.js';
import { renderMarkdown, escapeHtml } from './markdownRenderer.js';
import { computeDeckStats, getMasteryLevel } from './quizEngine.js';

export function showScreen(screenId) {
  document.querySelectorAll('.screen').forEach((el) => {
    el.classList.toggle('screen-active', el.id === screenId);
  });
  const main = document.querySelector('.app-main');
  if (main) main.scrollTop = 0;
}

export function showToast(message, variant = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const el = document.createElement('div');
  el.className = `toast toast-${variant}`;
  el.textContent = message;
  container.appendChild(el);

  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 180ms ease';
    setTimeout(() => el.remove(), 200);
  }, 2800);
}

export function renderParseErrors(errors) {
  const banner = document.getElementById('parseErrorsBanner');
  if (!banner) return;

  if (!errors || errors.length === 0) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
    return;
  }

  const items = errors
    .map((e) => `<li><strong>${escapeHtml(e.file)}</strong>: ${escapeHtml(e.message)}</li>`)
    .join('');

  banner.innerHTML = `<strong>${escapeHtml(t('parseErrorsHeading'))}</strong><ul>${items}</ul>`;
  banner.classList.remove('hidden');
}

export function renderDeckTree(decks, selectedDeckIds, progress, { onToggleDeck, onToggleSubject }) {
  const container = document.getElementById('deckTree');
  if (!container) return;
  container.innerHTML = '';

  if (decks.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <strong>${escapeHtml(t('emptyDecksTitle'))}</strong>
        <p>${escapeHtml(t('emptyDecksHint'))}</p>
      </div>
    `;
    return;
  }

  const groups = new Map();
  for (const deck of decks) {
    const subj = deck.subject || 'Uncategorized';
    if (!groups.has(subj)) groups.set(subj, []);
    groups.get(subj).push(deck);
  }

  const sortedSubjects = Array.from(groups.keys()).sort((a, b) => a.localeCompare(b));

  for (const subject of sortedSubjects) {
    const subjectDecks = groups.get(subject);
    const allSelected = subjectDecks.every((d) => selectedDeckIds.has(d.deck_id));

    const groupEl = document.createElement('div');
    groupEl.className = 'subject-group';

    const headerEl = document.createElement('div');
    headerEl.className = 'subject-header';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'subject-name';
    nameSpan.textContent = subject;

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'subject-toggle-btn';
    toggleBtn.textContent = allSelected ? t('subjectNone') : t('subjectAll');
    toggleBtn.addEventListener('click', () => {
      onToggleSubject(
        subjectDecks.map((d) => d.deck_id),
        !allSelected
      );
    });

    headerEl.append(nameSpan, toggleBtn);
    groupEl.appendChild(headerEl);

    for (const deck of subjectDecks) {
      const stats = computeDeckStats(deck, progress);
      const isChecked = selectedDeckIds.has(deck.deck_id);

      const row = document.createElement('label');
      row.className = 'deck-row';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = isChecked;
      checkbox.addEventListener('change', () => onToggleDeck(deck.deck_id, checkbox.checked));

      const info = document.createElement('div');
      info.className = 'deck-info';
      info.innerHTML = `
        <div class="deck-title">${escapeHtml(deck.title)}</div>
        <div class="deck-subtitle">${escapeHtml(deck.deck_id)}</div>
      `;

      const metrics = document.createElement('div');
      metrics.className = 'deck-metrics';
      metrics.innerHTML = `
        <div class="deck-count-row">
          <span>${stats.total} ${escapeHtml(t('questionsUnit'))}</span>
          <span class="deck-mastery-pct">${stats.percentMastered}%</span>
        </div>
        <div class="mini-progress" title="${stats.mastered}/${stats.total} mastered">
          <div class="mini-progress-fill" style="width: ${stats.percentMastered}%"></div>
        </div>
      `;

      row.append(checkbox, info, metrics);
      groupEl.appendChild(row);
    }

    container.appendChild(groupEl);
  }
}

export function updateStartButton(matchedCount) {
  const btn = document.getElementById('startQuizBtn');
  const badge = document.getElementById('matchedCountBadge');
  if (badge) badge.textContent = String(matchedCount);
  if (btn) btn.disabled = matchedCount === 0;
}

// ---------------------------------------------------------------------------
// Image slot helpers + paste hint (patch: "7. Papildinājumi renderer/js/ui.js")
// ---------------------------------------------------------------------------

function bindImageSlot(wrapId, imgId, relativePath) {
  const wrap = document.getElementById(wrapId);
  const img = document.getElementById(imgId);
  if (!wrap || !img) return;

  const baseUrl = relativePath ? window.api.resolveAssetUrl(relativePath) : null;
  if (!baseUrl) {
    wrap.classList.add('hidden');
    img.removeAttribute('src');
    return;
  }

  // Cache-busting query string guarantees replaced images refresh immediately
  const bustedUrl = `${baseUrl}?v=${Date.now()}`;
  img.onerror = () => wrap.classList.add('hidden');
  img.onload = () => wrap.classList.remove('hidden');
  img.src = bustedUrl;
}

export function updateCardImageSlot(target, relativePath) {
  if (target === 'question_image') {
    bindImageSlot('quizQuestionImageWrap', 'quizQuestionImageThumb', relativePath);
  } else {
    bindImageSlot('quizImageWrap', 'quizImageThumb', relativePath);
  }
}

export function updatePasteHint(revealed) {
  const hint = document.getElementById('quizPasteHint');
  if (!hint) return;
  hint.textContent = revealed ? t('pasteHintExplanation') : t('pasteHintQuestion');
}

// ---------------------------------------------------------------------------
// Quiz card rendering (replaced by patch)
// ---------------------------------------------------------------------------

export function renderQuizCard(session, progress, { onSelectMcq, onToggleCheckbox }) {
  const item = session.queue[session.index];
  if (!item) return;

  const { question, deckTitle } = item;
  const total = session.queue.length;
  const currentNum = session.index + 1;
  const pct = Math.round(((currentNum - 1) / total) * 100);

  document.getElementById('quizProgressText').textContent = `${currentNum} / ${total}`;
  document.getElementById('quizProgressFill').style.width = `${pct}%`;
  document.getElementById('quizDeckBadge').textContent = deckTitle;

  const mastery = getMasteryLevel(progress[question.id]);
  const masteryBadge = document.getElementById('quizMasteryBadge');
  masteryBadge.className = 'badge';
  if (mastery === 2) {
    masteryBadge.classList.add('badge-mastered');
    masteryBadge.textContent = t('masteryMastered');
  } else if (mastery === 1) {
    masteryBadge.classList.add('badge-learning');
    masteryBadge.textContent = t('masteryLearning');
  } else {
    masteryBadge.classList.add('badge-new');
    masteryBadge.textContent = t('masteryNew');
  }

  const tagsEl = document.getElementById('quizTags');
  tagsEl.innerHTML = (question.tags || [])
    .map((tag) => `<span class="tag-chip">#${escapeHtml(tag)}</span>`)
    .join('');

  document.getElementById('quizQuestionBody').innerHTML = renderMarkdown(question.question);

  // Show question_image immediately (before answer reveal); keep explanation image hidden
  bindImageSlot('quizQuestionImageWrap', 'quizQuestionImageThumb', question.question_image);
  bindImageSlot('quizImageWrap', 'quizImageThumb', null);
  updatePasteHint(false);

  document.getElementById('quizRevealedSection').classList.add('hidden');
  document.getElementById('quizGradeAgainBtn').classList.remove('is-primary-enter');
  document.getElementById('quizGradeGotItBtn').classList.remove('is-primary-enter');

  const mcqEl = document.getElementById('quizMcqOptions');
  const checkboxArea = document.getElementById('quizCheckboxArea');
  const checkboxEl = document.getElementById('quizCheckboxOptions');
  const checkboxActions = document.getElementById('quizCheckboxActions');
  const openEl = document.getElementById('quizOpenArea');
  const scratchpad = document.getElementById('quizScratchpad');

  mcqEl.classList.add('hidden');
  mcqEl.innerHTML = '';
  checkboxArea.classList.add('hidden');
  checkboxEl.innerHTML = '';
  openEl.classList.add('hidden');

  if (question.type === 'mcq' && question.options.length > 0) {
    mcqEl.classList.remove('hidden');

    question.options.forEach((optText, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mcq-option';
      btn.dataset.index = String(idx);
      btn.innerHTML = `
        <kbd>${idx + 1}</kbd>
        <div class="markdown-body">${renderMarkdown(optText, { inline: true })}</div>
      `;
      btn.addEventListener('click', () => {
        btn.blur();
        onSelectMcq(idx);
      });
      mcqEl.appendChild(btn);
    });
  } else if (question.type === 'checkbox' && question.options.length > 0) {
    checkboxArea.classList.remove('hidden');
    checkboxActions.classList.remove('hidden');

    question.options.forEach((optText, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mcq-option checkbox-option';
      btn.dataset.index = String(idx);
      btn.setAttribute('aria-pressed', 'false');
      btn.innerHTML = `
        <kbd>${idx + 1}</kbd>
        <span class="checkbox-box" aria-hidden="true">✓</span>
        <div class="markdown-body">${renderMarkdown(optText, { inline: true })}</div>
      `;
      btn.addEventListener('click', () => {
        btn.blur();
        onToggleCheckbox(idx);
      });
      checkboxEl.appendChild(btn);
    });
  } else {
    openEl.classList.remove('hidden');
    scratchpad.value = '';
  }
}

// NOTE: preserved from the original file — not part of the patch.
export function updateCheckboxOptionVisuals(selectedIndices) {
  const buttons = document.querySelectorAll('#quizCheckboxOptions .checkbox-option');
  buttons.forEach((btn, idx) => {
    const isSelected = selectedIndices.has(idx);
    btn.classList.toggle('option-selected', isSelected);
    btn.setAttribute('aria-pressed', String(isSelected));
  });
}

export function revealQuizCard(
  question,
  {
    mcqSelectedIndex = null,
    mcqCorrectIndex = -1,
    checkboxSelected = new Set(),
    checkboxCorrect = new Set(),
    checkboxExactMatch = false,
  } = {}
) {
  if (question.type === 'mcq') {
    const buttons = document.querySelectorAll('#quizMcqOptions .mcq-option');
    buttons.forEach((btn, idx) => {
      btn.disabled = true;
      if (idx === mcqCorrectIndex) {
        btn.classList.add('option-correct');
      } else if (idx === mcqSelectedIndex) {
        btn.classList.add('option-wrong');
      } else {
        btn.classList.add('option-dimmed');
      }
    });
  } else if (question.type === 'checkbox') {
    document.getElementById('quizCheckboxActions').classList.add('hidden');
    const buttons = document.querySelectorAll('#quizCheckboxOptions .checkbox-option');

    buttons.forEach((btn, idx) => {
      btn.disabled = true;
      btn.classList.remove('option-selected');

      const picked = checkboxSelected.has(idx);
      const isRight = checkboxCorrect.has(idx);
      const box = btn.querySelector('.checkbox-box');

      if (picked && isRight) {
        btn.classList.add('option-correct');
        if (box) box.textContent = '✓';
      } else if (picked && !isRight) {
        btn.classList.add('option-wrong');
        if (box) box.textContent = '✕';
      } else if (!picked && isRight) {
        btn.classList.add('option-missed-correct');
        if (box) box.textContent = '!';
      } else {
        btn.classList.add('option-dimmed');
      }
    });
  } else {
    document.getElementById('quizOpenArea').classList.add('hidden');
  }

  const answerBox = document.getElementById('quizAnswerBox');
  const answerBody = document.getElementById('quizAnswerBody');

  if (question.type === 'checkbox') {
    const resolvedLines =
      checkboxCorrect.size > 0
        ? Array.from(checkboxCorrect)
            .sort((a, b) => a - b)
            .map((i) => `- ${question.options[i]}`)
        : (Array.isArray(question.answer) ? question.answer : []).map((a) => `- ${a}`);

    if (resolvedLines.length > 0) {
      answerBox.classList.remove('hidden');
      answerBody.innerHTML = renderMarkdown(resolvedLines.join('\n'));
    } else {
      answerBox.classList.add('hidden');
    }
  } else if (question.answer) {
    answerBox.classList.remove('hidden');
    answerBody.innerHTML = renderMarkdown(question.answer);
  } else {
    answerBox.classList.add('hidden');
  }

  const expWrap = document.getElementById('quizExplanationWrap');
  const expBody = document.getElementById('quizExplanationBody');
  if (question.explanation) {
    expWrap.classList.remove('hidden');
    expBody.innerHTML = renderMarkdown(question.explanation);
  } else {
    expWrap.classList.add('hidden');
    expBody.innerHTML = '';
  }

  bindImageSlot('quizImageWrap', 'quizImageThumb', question.image);
  updatePasteHint(true);

  let shouldDefaultAgain = false;
  if (question.type === 'mcq') {
    shouldDefaultAgain =
      mcqSelectedIndex !== null &&
      mcqCorrectIndex !== -1 &&
      mcqSelectedIndex !== mcqCorrectIndex;
  } else if (question.type === 'checkbox') {
    shouldDefaultAgain = !checkboxExactMatch;
  }

  document.getElementById('quizGradeAgainBtn').classList.toggle('is-primary-enter', shouldDefaultAgain);
  document.getElementById('quizGradeGotItBtn').classList.toggle('is-primary-enter', !shouldDefaultAgain);

  document.getElementById('quizRevealedSection').classList.remove('hidden');
}

// ---------------------------------------------------------------------------
// Summary screen / import select / lightbox (unchanged)
// ---------------------------------------------------------------------------

export function renderSummaryScreen(summary) {
  document.getElementById('summaryAccuracy').textContent = `${summary.accuracy}%`;
  document.getElementById('summaryTime').textContent = summary.durationFormatted;
  document.getElementById('summaryCorrect').textContent = String(summary.correctCount);
  document.getElementById('summaryMissed').textContent = String(summary.missedCount);

  const missedSection = document.getElementById('summaryMissedSection');
  const missedList = document.getElementById('summaryMissedList');
  const retryBtn = document.getElementById('retryMissedBtn');

  if (summary.missedList.length > 0) {
    missedSection.classList.remove('hidden');
    retryBtn.classList.remove('hidden');
    missedList.innerHTML = summary.missedList
      .map(
        (item) => `
        <li>
          <div class="missed-list-deck">${escapeHtml(item.deckTitle)}</div>
          <div class="markdown-body">${renderMarkdown(item.question.question, { inline: true })}</div>
        </li>
      `
      )
      .join('');
  } else {
    missedSection.classList.add('hidden');
    retryBtn.classList.add('hidden');
    missedList.innerHTML = '';
  }
}

export function populateImportDeckSelect(decks) {
  const select = document.getElementById('importDeckSelect');
  if (!select) return;

  const prev = select.value;
  select.innerHTML = '';

  for (const deck of decks) {
    const opt = document.createElement('option');
    opt.value = deck.deck_id;
    opt.textContent = `${deck.subject} — ${deck.title} (${deck.questions.length})`;
    select.appendChild(opt);
  }

  if (prev && decks.some((d) => d.deck_id === prev)) {
    select.value = prev;
  }
}

export function createLightboxController() {
  const backdrop = document.getElementById('imageLightbox');
  const stage = document.getElementById('lightboxStage');
  const img = document.getElementById('lightboxImg');
  const zoomLabel = document.getElementById('lightboxZoomLabel');

  let scale = 1;
  let tx = 0;
  let ty = 0;
  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;

  function applyTransform() {
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  }

  function reset() {
    scale = 1;
    tx = 0;
    ty = 0;
    applyTransform();
  }

  function setZoom(nextScale) {
    scale = Math.min(5, Math.max(0.5, Number(nextScale.toFixed(2))));
    if (scale === 1) {
      tx = 0;
      ty = 0;
    }
    applyTransform();
  }

  function open(src) {
    if (!src) return;
    img.src = src;
    reset();
    backdrop.classList.remove('hidden');
  }

  function close() {
    backdrop.classList.add('hidden');
  }

  function isOpen() {
    return !backdrop.classList.contains('hidden');
  }

  document.getElementById('lightboxCloseBtn').addEventListener('click', close);
  document.getElementById('lightboxZoomInBtn').addEventListener('click', () => setZoom(scale + 0.25));
  document.getElementById('lightboxZoomOutBtn').addEventListener('click', () => setZoom(scale - 0.25));
  document.getElementById('lightboxZoomResetBtn').addEventListener('click', reset);

  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.2 : -0.2;
    setZoom(scale + delta);
  });

  stage.addEventListener('mousedown', (e) => {
    if (e.target === stage && scale === 1) {
      close();
      return;
    }
    dragging = true;
    dragStartX = e.clientX - tx;
    dragStartY = e.clientY - ty;
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    tx = e.clientX - dragStartX;
    ty = e.clientY - dragStartY;
    applyTransform();
  });

  window.addEventListener('mouseup', () => {
    dragging = false;
  });

  return { open, close, isOpen };
}