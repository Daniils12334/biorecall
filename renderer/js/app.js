/**
 * BioRecall Renderer Entry Point.
 * Orchestrates application state, IPC sync, image paste/drop, modal validation,
 * and keyboard-first routing.
 */

import { t, toggleLocale, applyStaticTranslations } from './i18n.js';
import { sanitizeAndParseDeckInput } from './jsonSanitizer.js';
import { extractImageFromTransfer, processImageBlob } from './imageProcessor.js';
import {
  buildFilteredPool,
  createQuizSession,
  resolveCorrectMcqIndex,
  resolveCorrectCheckboxIndices,
  isCheckboxSelectionExact,
  recordCardOutcome,
  computeSessionSummary,
} from './quizEngine.js';
import {
  showScreen,
  showToast,
  renderParseErrors,
  renderDeckTree,
  updateStartButton,
  renderQuizCard,
  updateCheckboxOptionVisuals,
  updateCardImageSlot,
  updatePasteHint,
  revealQuizCard,
  renderSummaryScreen,
  populateImportDeckSelect,
  createLightboxController,
} from './ui.js';

// ---------------------------------------------------------------------------
// Application State
// ---------------------------------------------------------------------------

const state = {
  screen: 'home', // 'home' | 'quiz' | 'summary'
  decks: [],
  parseErrors: [],
  progress: {},
  selectedDeckIds: new Set(),
  config: {
    mode: 'all',
    limit: '25',
    type: 'both',
    requeueMissed: true,
  },
  session: null,
  cardState: {
    revealed: false,
    mcqSelectedIndex: null,
    mcqCorrectIndex: -1,
    checkboxSelected: new Set(),
    checkboxCorrect: new Set(),
    checkboxExactMatch: false,
  },
  importModal: {
    open: false,
    targetMode: 'existing',
    parsedResult: null,
  },
};

let lightbox = null;
let dragCounter = 0;

// ---------------------------------------------------------------------------
// Data Loading & Home Rendering
// ---------------------------------------------------------------------------

async function loadAllData({ silent = false } = {}) {
  try {
    const [{ decks, errors }, progress] = await Promise.all([
      window.api.getDecks(),
      window.api.getProgress(),
    ]);

    const isFirstLoad = state.decks.length === 0 && state.selectedDeckIds.size === 0;
    const previousIds = new Set(state.decks.map((d) => d.deck_id));

    state.decks = decks;
    state.parseErrors = errors;
    state.progress = progress || {};

    for (const deck of decks) {
      if (isFirstLoad || !previousIds.has(deck.deck_id)) {
        state.selectedDeckIds.add(deck.deck_id);
      }
    }

    const currentIds = new Set(decks.map((d) => d.deck_id));
    for (const id of Array.from(state.selectedDeckIds)) {
      if (!currentIds.has(id)) state.selectedDeckIds.delete(id);
    }

    renderHome();
    populateImportDeckSelect(state.decks);

    if (!silent) {
      showToast(t('toastRefreshed', { count: decks.length }), 'success');
    }
  } catch (err) {
    console.error('[BioRecall] Failed to load decks:', err);
    showToast(err instanceof Error ? err.message : String(err), 'error');
  }
}

function getMatchedPool() {
  return buildFilteredPool(state.decks, state.selectedDeckIds, state.progress, state.config);
}

function renderHome() {
  renderParseErrors(state.parseErrors);
  renderDeckTree(state.decks, state.selectedDeckIds, state.progress, {
    onToggleDeck: (deckId, checked) => {
      if (checked) state.selectedDeckIds.add(deckId);
      else state.selectedDeckIds.delete(deckId);
      renderHome();
    },
    onToggleSubject: (deckIds, selectAll) => {
      for (const id of deckIds) {
        if (selectAll) state.selectedDeckIds.add(id);
        else state.selectedDeckIds.delete(id);
      }
      renderHome();
    },
  });

  const matched = getMatchedPool();
  const effectiveCount =
    state.config.limit === 'all'
      ? matched.length
      : Math.min(matched.length, Number(state.config.limit));

  updateStartButton(effectiveCount);
}

// ---------------------------------------------------------------------------
// Active Quiz Runner Logic
// ---------------------------------------------------------------------------

function startSession(items, customConfig = state.config) {
  if (!items || items.length === 0) return;

  state.session = createQuizSession(items, customConfig);
  state.screen = 'quiz';
  showScreen('screen-quiz');
  loadCurrentCard();
}

function loadCurrentCard() {
  state.cardState = {
    revealed: false,
    mcqSelectedIndex: null,
    mcqCorrectIndex: -1,
    checkboxSelected: new Set(),
    checkboxCorrect: new Set(),
    checkboxExactMatch: false,
  };

  renderQuizCard(state.session, state.progress, {
    onSelectMcq: handleMcqSelection,
    onToggleCheckbox: handleCheckboxToggle,
  });
}

function handleMcqSelection(selectedIndex) {
  if (state.cardState.revealed || !state.session) return;

  const item = state.session.queue[state.session.index];
  if (!item || item.question.type !== 'mcq') return;
  if (selectedIndex < 0 || selectedIndex >= item.question.options.length) return;

  const correctIndex = resolveCorrectMcqIndex(item.question);
  state.cardState = {
    ...state.cardState,
    revealed: true,
    mcqSelectedIndex: selectedIndex,
    mcqCorrectIndex: correctIndex,
  };

  revealQuizCard(item.question, {
    mcqSelectedIndex: selectedIndex,
    mcqCorrectIndex: correctIndex,
  });
}

function handleCheckboxToggle(index) {
  if (state.cardState.revealed || !state.session) return;

  const item = state.session.queue[state.session.index];
  if (!item || item.question.type !== 'checkbox') return;
  if (index < 0 || index >= item.question.options.length) return;

  if (state.cardState.checkboxSelected.has(index)) {
    state.cardState.checkboxSelected.delete(index);
  } else {
    state.cardState.checkboxSelected.add(index);
  }

  updateCheckboxOptionVisuals(state.cardState.checkboxSelected);
}

function handleCheckboxSubmit() {
  if (state.cardState.revealed || !state.session) return;

  const item = state.session.queue[state.session.index];
  if (!item || item.question.type !== 'checkbox') return;

  const correctSet = resolveCorrectCheckboxIndices(item.question);
  const exact = isCheckboxSelectionExact(state.cardState.checkboxSelected, correctSet);

  state.cardState.revealed = true;
  state.cardState.checkboxCorrect = correctSet;
  state.cardState.checkboxExactMatch = exact;

  revealQuizCard(item.question, {
    checkboxSelected: state.cardState.checkboxSelected,
    checkboxCorrect: correctSet,
    checkboxExactMatch: exact,
  });
}

function handleOpenReveal() {
  if (state.cardState.revealed || !state.session) return;

  const item = state.session.queue[state.session.index];
  if (!item) return;

  state.cardState.revealed = true;
  revealQuizCard(item.question);
}

async function handleGrade(outcome, { explicitMaster = false } = {}) {
  if (!state.cardState.revealed || !state.session) return;

  const res = recordCardOutcome(state.session, state.progress, outcome, { explicitMaster });
  if (!res) return;

  window.api.saveProgress(state.progress).catch((err) => {
    console.error('[BioRecall] Failed to save progress:', err);
  });

  if (res.isDone) {
    finishSession();
  } else {
    loadCurrentCard();
  }
}

function finishSession() {
  const summary = computeSessionSummary(state.session);
  state.screen = 'summary';
  renderSummaryScreen(summary);
  showScreen('screen-summary');
}

function exitQuizToHome() {
  state.session = null;
  state.screen = 'home';
  showScreen('screen-home');
  renderHome();
}

// ---------------------------------------------------------------------------
// Quick Image Paste / Drop & Removal
// ---------------------------------------------------------------------------

function syncQuestionImageInMemory(deckId, questionId, target, relativePath) {
  // Update all copies in current session queue (including re-queued items)
  if (state.session) {
    for (const qItem of state.session.queue) {
      if (qItem.deckId === deckId && qItem.question.id === questionId) {
        qItem.question[target] = relativePath;
      }
    }
  }

  // Update master decks cache in memory
  const deck = state.decks.find((d) => d.deck_id === deckId);
  if (deck) {
    const q = deck.questions.find((entry) => entry.id === questionId);
    if (q) q[target] = relativePath;
  }
}

async function attachImageBlobToCurrentCard(blob) {
  if (state.screen !== 'quiz' || !state.session) return;
  const item = state.session.queue[state.session.index];
  if (!item) return;

  // Smart target: before reveal -> question_image; after reveal -> explanation image
  const target = state.cardState.revealed ? 'image' : 'question_image';

  try {
    const { bytes, ext, sizeKb } = await processImageBlob(blob);
    const res = await window.api.attachImage({
      deckId: item.deckId,
      questionId: item.question.id,
      target,
      bytes,
      ext,
    });

    syncQuestionImageInMemory(item.deckId, item.question.id, target, res.relativePath);
    updateCardImageSlot(target, res.relativePath);

    const toastKey = target === 'question_image' ? 'toastImageAttachedQ' : 'toastImageAttachedExp';
    showToast(t(toastKey, { size: sizeKb }), 'success');
  } catch (err) {
    console.error('[BioRecall] Failed to attach image:', err);
    showToast(err instanceof Error ? err.message : String(err), 'error');
  }
}

async function handleRemoveCardImage(target) {
  if (state.screen !== 'quiz' || !state.session) return;
  const item = state.session.queue[state.session.index];
  if (!item) return;

  try {
    await window.api.removeImage({
      deckId: item.deckId,
      questionId: item.question.id,
      target,
    });

    syncQuestionImageInMemory(item.deckId, item.question.id, target, null);
    updateCardImageSlot(target, null);
    showToast(t('toastImageRemoved'), 'info');
  } catch (err) {
    showToast(err instanceof Error ? err.message : String(err), 'error');
  }
}

function handleGlobalPaste(e) {
  if (state.screen !== 'quiz' || !state.session) return;
  if (state.importModal.open || (lightbox && lightbox.isOpen())) return;

  const imageBlob = extractImageFromTransfer(e.clipboardData);
  if (!imageBlob) return; // Allow normal text pasting into scratchpad

  e.preventDefault();
  attachImageBlobToCurrentCard(imageBlob);
}

function setDropOverlayVisible(visible) {
  const overlay = document.getElementById('quizDropOverlay');
  const overlayText = document.getElementById('quizDropOverlayText');
  if (!overlay) return;

  if (visible && overlayText) {
    overlayText.textContent = state.cardState.revealed
      ? t('dropHintExplanation')
      : t('dropHintQuestion');
  }
  overlay.classList.toggle('hidden', !visible);
}

// ---------------------------------------------------------------------------
// Quick Paste & Append JSON Modal
// ---------------------------------------------------------------------------

function openImportModal() {
  state.importModal.open = true;
  populateImportDeckSelect(state.decks);

  const defaultMode = state.decks.length === 0 ? 'new' : 'existing';
  setImportTargetMode(defaultMode);

  document.getElementById('importJsonInput').value = '';
  document.getElementById('importNewDeckId').value = '';
  document.getElementById('importNewDeckSubject').value = '';
  document.getElementById('importNewDeckTitle').value = '';

  updateImportPreview();
  document.getElementById('importModal').classList.remove('hidden');
  document.getElementById('importJsonInput').focus();
}

function closeImportModal() {
  state.importModal.open = false;
  document.getElementById('importModal').classList.add('hidden');
}

function setImportTargetMode(mode) {
  state.importModal.targetMode = mode;

  document.querySelectorAll('#importTargetMode .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.value === mode);
  });

  document.getElementById('importExistingDeckWrap').classList.toggle('hidden', mode !== 'existing');
  document.getElementById('importNewDeckFields').classList.toggle('hidden', mode !== 'new');
  updateImportPreview({ autofillMeta: true });
}

function updateImportPreview({ autofillMeta = false } = {}) {
  const raw = document.getElementById('importJsonInput').value;
  const previewBox = document.getElementById('importPreviewBox');
  const confirmBtn = document.getElementById('importConfirmBtn');

  const result = sanitizeAndParseDeckInput(raw);
  state.importModal.parsedResult = result;

  if (autofillMeta && result.ok && result.deckMeta && state.importModal.targetMode === 'new') {
    const idInput = document.getElementById('importNewDeckId');
    const subjInput = document.getElementById('importNewDeckSubject');
    const titleInput = document.getElementById('importNewDeckTitle');
    if (!idInput.value && result.deckMeta.deck_id) idInput.value = result.deckMeta.deck_id;
    if (!subjInput.value && result.deckMeta.subject) subjInput.value = result.deckMeta.subject;
    if (!titleInput.value && result.deckMeta.title) titleInput.value = result.deckMeta.title;
  }

  previewBox.className = 'import-preview';

  if (result.empty) {
    previewBox.textContent = t('importIdle');
    confirmBtn.disabled = true;
    return;
  }

  if (!result.ok) {
    previewBox.classList.add('preview-error');
    previewBox.textContent = `JSON Error: ${result.error}`;
    confirmBtn.disabled = true;
    return;
  }

  const mcqCount = result.questions.filter((q) => q.type === 'mcq').length;
  const checkboxCount = result.questions.filter((q) => q.type === 'checkbox').length;
  const openCount = result.questions.length - mcqCount - checkboxCount;

  let targetError = null;
  if (state.importModal.targetMode === 'existing') {
    const selectedId = document.getElementById('importDeckSelect').value;
    if (!selectedId) targetError = t('importNoDeckSelected');
  } else {
    const newId = document.getElementById('importNewDeckId').value.trim();
    const newTitle = document.getElementById('importNewDeckTitle').value.trim();
    if (!newId || !newTitle) targetError = t('importMissingMeta');
  }

  let html = `<div><strong>${t('importReady', {
    count: result.questions.length,
    mcq: mcqCount,
    checkbox: checkboxCount,
    open: openCount,
  })}</strong></div>`;

  const notes = [...result.fixes, ...result.warnings];
  if (notes.length > 0) {
    html += `<ul class="preview-fixes">${notes.map((n) => `<li>${n}</li>`).join('')}</ul>`;
  }

  if (targetError) {
    previewBox.classList.add('preview-error');
    html += `<div style="margin-top:6px;">${targetError}</div>`;
    confirmBtn.disabled = true;
  } else {
    previewBox.classList.add('preview-ok');
    confirmBtn.disabled = false;
  }

  previewBox.innerHTML = html;
}

async function submitImportModal() {
  const result = state.importModal.parsedResult;
  if (!result || !result.ok) return;

  const confirmBtn = document.getElementById('importConfirmBtn');
  confirmBtn.disabled = true;

  try {
    if (state.importModal.targetMode === 'existing') {
      const deckId = document.getElementById('importDeckSelect').value;
      const res = await window.api.appendQuestions({
        deckId,
        newQuestions: result.questions,
      });
      showToast(t('toastAppended', { count: res.addedCount, deck: deckId }), 'success');
    } else {
      const deck_id = document.getElementById('importNewDeckId').value.trim();
      const subject = document.getElementById('importNewDeckSubject').value.trim() || 'Uncategorized';
      const title = document.getElementById('importNewDeckTitle').value.trim();

      const res = await window.api.createDeck({
        deck_id,
        subject,
        title,
        questions: result.questions,
      });
      state.selectedDeckIds.add(res.deck.deck_id);
      showToast(
        t('toastCreated', { deck: res.deck.deck_id, count: res.deck.questions.length }),
        'success'
      );
    }

    closeImportModal();
    await loadAllData({ silent: true });
  } catch (err) {
    showToast(err instanceof Error ? err.message : String(err), 'error');
    confirmBtn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Global Keyboard-First Router
// ---------------------------------------------------------------------------

function isTextInputFocused() {
  const active = document.activeElement;
  if (!active) return false;
  const tag = active.tagName;
  return tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || active.isContentEditable;
}

function openActiveCardImageInLightbox() {
  if (!state.session) return false;
  const item = state.session.queue[state.session.index];
  if (!item) return false;

  // Prefer explanation image once revealed; otherwise open question image
  const expThumb = document.getElementById('quizImageThumb');
  const qThumb = document.getElementById('quizQuestionImageThumb');

  if (state.cardState.revealed && item.question.image && expThumb?.src) {
    lightbox.open(expThumb.src);
    return true;
  }
  if (item.question.question_image && qThumb?.src) {
    lightbox.open(qThumb.src);
    return true;
  }
  return false;
}

function handleGlobalKeydown(e) {
  // Ignore shortcuts when Ctrl/Alt/Meta is held (so Ctrl+V, Ctrl+C, etc. work natively)
  const hasModifier = e.ctrlKey || e.metaKey || e.altKey;

  if (lightbox && lightbox.isOpen()) {
    if (e.key === 'Escape' || (!hasModifier && e.key.toLowerCase() === 'i')) {
      e.preventDefault();
      lightbox.close();
    }
    return;
  }

  if (state.importModal.open) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeImportModal();
    }
    return;
  }

  if (state.screen === 'home') {
    if (e.key === 'Enter' && !hasModifier && !isTextInputFocused()) {
      const btn = document.getElementById('startQuizBtn');
      if (btn && !btn.disabled) {
        e.preventDefault();
        startSession(getMatchedPool());
      }
    }
    return;
  }

  if (state.screen === 'summary') {
    if (e.key === 'Escape') {
      e.preventDefault();
      exitQuizToHome();
    }
    return;
  }

  if (state.screen === 'quiz' && state.session) {
    const item = state.session.queue[state.session.index];
    if (!item) return;

    const typing = isTextInputFocused();

    if (e.key === 'Escape') {
      e.preventDefault();
      exitQuizToHome();
      return;
    }

    if (typing) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !state.cardState.revealed) {
        e.preventDefault();
        document.activeElement.blur();
        handleOpenReveal();
      }
      return;
    }

    if (hasModifier) return;

    const keyLower = e.key.toLowerCase();

    // [I] opens lightbox both pre-reveal (question_image) and post-reveal (explanation image)
    if (keyLower === 'i') {
      if (openActiveCardImageInLightbox()) {
        e.preventDefault();
      }
      return;
    }

    // Pre-Answer State
    if (!state.cardState.revealed) {
      if (item.question.type === 'mcq') {
        if (/^[1-9]$/.test(e.key)) {
          const idx = Number(e.key) - 1;
          if (idx < item.question.options.length) {
            e.preventDefault();
            handleMcqSelection(idx);
          }
        }
      } else if (item.question.type === 'checkbox') {
        if (/^[1-9]$/.test(e.key)) {
          const idx = Number(e.key) - 1;
          if (idx < item.question.options.length) {
            e.preventDefault();
            handleCheckboxToggle(idx);
          }
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleCheckboxSubmit();
        }
      } else {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          handleOpenReveal();
        }
      }
      return;
    }

    // Post-Answer (Revealed) State
    if (keyLower === 'a' || e.key === '1') {
      e.preventDefault();
      handleGrade('again');
      return;
    }

    if (keyLower === 'd' || e.key === '2') {
      e.preventDefault();
      handleGrade('got_it');
      return;
    }

    if (keyLower === 'm') {
      e.preventDefault();
      handleGrade('got_it', { explicitMaster: true });
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      let defaultAgain = false;

      if (item.question.type === 'mcq') {
        defaultAgain =
          state.cardState.mcqSelectedIndex !== null &&
          state.cardState.mcqCorrectIndex !== -1 &&
          state.cardState.mcqSelectedIndex !== state.cardState.mcqCorrectIndex;
      } else if (item.question.type === 'checkbox') {
        defaultAgain = !state.cardState.checkboxExactMatch;
      }

      handleGrade(defaultAgain ? 'again' : 'got_it');
    }
  }
}

// ---------------------------------------------------------------------------
// Wire Event Listeners & Boot
// ---------------------------------------------------------------------------

function bindSegmentedGroup(groupId, onChange) {
  const group = document.getElementById(groupId);
  if (!group) return;

  group.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    group.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    onChange(btn.dataset.value);
  });
}

function bindDragAndDrop() {
  const card = document.getElementById('quizCard');
  if (!card) return;

  // Prevent Electron from navigating to a dropped file anywhere in the window
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  card.addEventListener('dragenter', (e) => {
    if (state.screen !== 'quiz') return;
    e.preventDefault();
    dragCounter += 1;
    setDropOverlayVisible(true);
  });

  card.addEventListener('dragleave', (e) => {
    if (state.screen !== 'quiz') return;
    e.preventDefault();
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) setDropOverlayVisible(false);
  });

  card.addEventListener('drop', (e) => {
    if (state.screen !== 'quiz') return;
    e.preventDefault();
    dragCounter = 0;
    setDropOverlayVisible(false);

    const imageBlob = extractImageFromTransfer(e.dataTransfer);
    if (imageBlob) {
      attachImageBlobToCurrentCard(imageBlob);
    }
  });
}

function bindEvents() {
  // Topbar
  document.getElementById('refreshDecksBtn').addEventListener('click', () => loadAllData());
  document.getElementById('openFolderBtn').addEventListener('click', async () => {
    const res = await window.api.openDecksFolder();
    if (!res.success && res.error) {
      showToast(t('toastFolderError', { err: res.error }), 'error');
    }
  });
  document.getElementById('openImportModalBtn').addEventListener('click', openImportModal);
  document.getElementById('langToggleBtn').addEventListener('click', () => {
    toggleLocale();
    if (state.screen === 'home') renderHome();
    if (state.screen === 'quiz') updatePasteHint(state.cardState.revealed);
  });

  // Home selection controls
  document.getElementById('selectAllDecksBtn').addEventListener('click', () => {
    state.decks.forEach((d) => state.selectedDeckIds.add(d.deck_id));
    renderHome();
  });
  document.getElementById('selectNoneDecksBtn').addEventListener('click', () => {
    state.selectedDeckIds.clear();
    renderHome();
  });

  bindSegmentedGroup('modeGroup', (val) => {
    state.config.mode = val;
    renderHome();
  });
  bindSegmentedGroup('limitGroup', (val) => {
    state.config.limit = val;
    renderHome();
  });
  bindSegmentedGroup('typeGroup', (val) => {
    state.config.type = val;
    renderHome();
  });

  document.getElementById('requeueToggle').addEventListener('change', (e) => {
    state.config.requeueMissed = e.target.checked;
  });

  document.getElementById('startQuizBtn').addEventListener('click', () => {
    startSession(getMatchedPool());
  });

  // Quiz Runner
  document.getElementById('quizExitBtn').addEventListener('click', exitQuizToHome);
  document.getElementById('quizRevealBtn').addEventListener('click', handleOpenReveal);
  document.getElementById('quizCheckboxSubmitBtn').addEventListener('click', handleCheckboxSubmit);
  document.getElementById('quizGradeAgainBtn').addEventListener('click', () => handleGrade('again'));
  document.getElementById('quizGradeGotItBtn').addEventListener('click', () => handleGrade('got_it'));
  document
    .getElementById('quizGradeMasterBtn')
    .addEventListener('click', () => handleGrade('got_it', { explicitMaster: true }));

  // Image Lightbox & Remove Controls
  document.getElementById('quizQuestionImageBtn').addEventListener('click', () => {
    const thumb = document.getElementById('quizQuestionImageThumb');
    if (thumb?.src) lightbox.open(thumb.src);
  });
  document.getElementById('quizImageBtn').addEventListener('click', () => {
    const thumb = document.getElementById('quizImageThumb');
    if (thumb?.src) lightbox.open(thumb.src);
  });
  document.getElementById('quizQuestionImageRemoveBtn').addEventListener('click', () => {
    handleRemoveCardImage('question_image');
  });
  document.getElementById('quizImageRemoveBtn').addEventListener('click', () => {
    handleRemoveCardImage('image');
  });

  // Summary
  document.getElementById('retryMissedBtn').addEventListener('click', () => {
    if (!state.session) return;
    const missed = Array.from(state.session.missedItems.values());
    startSession(missed, { ...state.config, limit: 'all' });
  });
  document.getElementById('backToHomeBtn').addEventListener('click', exitQuizToHome);

  // Quick Paste & Append Modal
  document.getElementById('importModalCloseBtn').addEventListener('click', closeImportModal);
  document.getElementById('importCancelBtn').addEventListener('click', closeImportModal);
  document.getElementById('importConfirmBtn').addEventListener('click', submitImportModal);
  document.getElementById('importModal').addEventListener('click', (e) => {
    if (e.target.id === 'importModal') closeImportModal();
  });

  bindSegmentedGroup('importTargetMode', setImportTargetMode);
  document
    .getElementById('importJsonInput')
    .addEventListener('input', () => updateImportPreview({ autofillMeta: true }));
  document.getElementById('importDeckSelect').addEventListener('change', () => updateImportPreview());
  document.getElementById('importNewDeckId').addEventListener('input', () => updateImportPreview());
  document.getElementById('importNewDeckTitle').addEventListener('input', () => updateImportPreview());

  // Global Keyboard, Paste, Drag-and-Drop & Filesystem Watcher
  window.addEventListener('keydown', handleGlobalKeydown);
  window.addEventListener('paste', handleGlobalPaste);
  bindDragAndDrop();

  window.api.onDecksChanged(() => {
    if (state.screen === 'home') {
      loadAllData({ silent: true });
    }
  });
}

async function boot() {
  applyStaticTranslations();
  lightbox = createLightboxController();
  bindEvents();
  await loadAllData({ silent: true });
}

boot();