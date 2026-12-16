/**
 * Minimal offline i18n dictionary (Latvian default + English toggle).
 */

const STORAGE_KEY = 'biorecall_locale';

const DICT = {
  lv: {
    refreshDecks: 'Atsvaidzināt',
    openFolder: 'Atvērt mapi',
    quickImport: '+ Ielīmēt JSON',
    decksHeading: 'Kāršu komplekti',
    selectAll: 'Visi',
    selectNone: 'Neviens',
    subjectAll: 'Visi',
    subjectNone: 'Neviens',
    emptyDecksTitle: 'Nav atrasts neviens kāršu komplekts',
    emptyDecksHint: 'Ievieto .json failu mapē /decks/ vai izmanto "+ Ielīmēt JSON".',
    parseErrorsHeading: 'Dažus failus neizdevās nolasīt:',
    sessionConfig: 'Sesijas iestatījumi',
    modeLabel: 'Režīms',
    modeAll: 'Visi (sajaukti)',
    modeWeak: 'Vājākie un kļūdas (līmenis < 2)',
    modeNew: 'Tikai jaunie (līmenis = 0)',
    limitLabel: 'Jautājumu skaits',
    limitAll: 'Visi',
    typeLabel: 'Jautājumu tips',
    typeBoth: 'Visi',
    typeMcq: 'MCQ',
    typeCheckbox: 'Checkbox',
    typeOpen: 'Atvērtie',
    requeueLabel: 'Atkārtot kļūdainos jautājumus sesijas beigās',
    startQuiz: 'Sākt testu',
    homeShortcutHint: 'Padoms: Spied Enter, lai sāktu sesiju',
    exitQuiz: 'Iziet',
    zoomImage: 'Palielināt',
    checkboxHint: 'Izvēlies visas pareizās atbildes (taustiņi 1–9), tad nospied Enter',
    submitCheckbox: 'Pārbaudīt atbildi',
    scratchpadPlaceholder: 'Neobligāts melnraksts atbildes pārdomāšanai (Ctrl+Enter, lai atklātu)...',
    showAnswer: 'Parādīt atbildi',
    correctAnswerLabel: 'Pareizā atbilde',
    explanationLabel: 'Skaidrojums',
    gradeAgain: 'Vēlreiz',
    gradeGotIt: 'Zinu',
    gradeMaster: 'Apgūts',
    masteryNew: 'Jauns',
    masteryLearning: 'Mācos',
    masteryMastered: 'Apgūts',
    summaryHeading: 'Sesija pabeigta',
    statAccuracy: 'Precizitāte',
    statTime: 'Laiks',
    statCorrect: 'Pareizi',
    statMissed: 'Kļūdaini',
    missedListHeading: 'Jautājumi atkārtošanai',
    retryMissed: 'Atkārtot kļūdainos jautājumus',
    backToGenerator: 'Atpakaļ uz sākumu',
    importTitle: 'Ielīmēt un pievienot JSON',
    importToExisting: 'Esošam komplektam',
    importCreateNew: 'Izveidot jaunu komplektu',
    targetDeckLabel: 'Mērķa komplekts',
    deckIdLabel: 'Deck ID (faila nosaukums)',
    subjectLabel: 'Priekšmets',
    titleLabel: 'Nosaukums',
    jsonInputLabel: 'Ielīmē JSON masīvu [...] vai pilnu komplekta objektu {...}',
    cancel: 'Atcelt',
    importSave: 'Saglabāt jautājumus',
    importIdle: 'Ielīmē JSON, lai redzētu priekšskatījumu.',
    importReady: 'Gatavs pievienošanai: {count} derīgi jautājumi ({mcq} MCQ, {checkbox} Checkbox, {open} atvērtie).',
    importSanitized: 'Automātiski labots: {fixes}',
    importNoDeckSelected: 'Izvēlies mērķa komplektu vai pārslēdzies uz jauna komplekta izveidi.',
    importMissingMeta: 'Norādi gan Deck ID, gan nosaukumu jaunajam komplektam.',
    toastRefreshed: 'Komplekti atsvaidzināti ({count}).',
    toastAppended: 'Pievienoti {count} jautājumi komplektam "{deck}".',
    toastCreated: 'Izveidots jauns komplekts "{deck}" ({count} jautājumi).',
    toastFolderError: 'Neizdevās atvērt mapi: {err}',
    questionsUnit: 'jaut.',
    pasteHintQuestion: 'Ctrl+V vai ievelc bildi → pievienot jautājumam',
    pasteHintExplanation: 'Ctrl+V vai ievelc bildi → pievienot skaidrojumam',
    dropHintQuestion: 'Atlaid attēlu, lai pievienotu JAUTĀJUMAM',
    dropHintExplanation: 'Atlaid attēlu, lai pievienotu SKAIDROJUMAM',
    toastImageAttachedQ: 'Jautājuma attēls saglabāts ({size} KB).',
    toastImageAttachedExp: 'Skaidrojuma attēls saglabāts ({size} KB).',
    toastImageRemoved: 'Attēls noņemts.',
  },
  en: {
    refreshDecks: 'Refresh',
    openFolder: 'Open Decks Folder',
    quickImport: '+ Paste JSON',
    decksHeading: 'Study Decks',
    selectAll: 'All',
    selectNone: 'None',
    subjectAll: 'All',
    subjectNone: 'None',
    emptyDecksTitle: 'No study decks found',
    emptyDecksHint: 'Drop a .json file into /decks/ or use "+ Paste JSON".',
    parseErrorsHeading: 'Some deck files could not be parsed:',
    sessionConfig: 'Session Configuration',
    modeLabel: 'Mode',
    modeAll: 'All (Shuffled)',
    modeWeak: 'Weakest & Mistakes (level < 2)',
    modeNew: 'New Only (level = 0)',
    limitLabel: 'Question Limit',
    limitAll: 'All',
    typeLabel: 'Question Types',
    typeBoth: 'All',
    typeMcq: 'MCQ',
    typeCheckbox: 'Checkbox',
    typeOpen: 'Open',
    requeueLabel: 'Re-queue missed questions at end of session',
    startQuiz: 'Start Quiz',
    homeShortcutHint: 'Tip: Press Enter to start the session',
    exitQuiz: 'Exit',
    zoomImage: 'Zoom',
    checkboxHint: 'Select all correct answers (keys 1–9), then press Enter',
    submitCheckbox: 'Check Answer',
    scratchpadPlaceholder: 'Optional scratchpad for active recall (Ctrl+Enter to reveal)...',
    showAnswer: 'Show Answer',
    correctAnswerLabel: 'Correct Answer',
    explanationLabel: 'Explanation',
    gradeAgain: 'Again',
    gradeGotIt: 'Got it',
    gradeMaster: 'Master',
    masteryNew: 'New',
    masteryLearning: 'Learning',
    masteryMastered: 'Mastered',
    summaryHeading: 'Session Complete',
    statAccuracy: 'Accuracy',
    statTime: 'Time',
    statCorrect: 'Correct',
    statMissed: 'Missed',
    missedListHeading: 'Missed Questions',
    retryMissed: 'Retry Missed Questions',
    backToGenerator: 'Back to Generator',
    importTitle: 'Quick Paste & Append JSON',
    importToExisting: 'Append to Existing Deck',
    importCreateNew: 'Create New Deck',
    targetDeckLabel: 'Target Deck',
    deckIdLabel: 'Deck ID (filename)',
    subjectLabel: 'Subject',
    titleLabel: 'Title',
    jsonInputLabel: 'Paste a JSON array [...] or full deck JSON {...}',
    cancel: 'Cancel',
    importSave: 'Save Questions',
    importIdle: 'Paste JSON above to see live validation.',
    importReady: 'Ready to save: {count} valid questions ({mcq} MCQ, {checkbox} Checkbox, {open} Open).',
    importSanitized: 'Auto-fixed: {fixes}',
    importNoDeckSelected: 'Select an existing deck or switch to Create New Deck.',
    importMissingMeta: 'Provide both a Deck ID and Title for the new deck.',
    toastRefreshed: 'Decks refreshed ({count}).',
    toastAppended: 'Appended {count} questions to "{deck}".',
    toastCreated: 'Created new deck "{deck}" ({count} questions).',
    toastFolderError: 'Could not open folder: {err}',
    questionsUnit: 'qs',
    pasteHintQuestion: 'Ctrl+V or drop image → attach to question',
    pasteHintExplanation: 'Ctrl+V or drop image → attach to explanation',
    dropHintQuestion: 'Drop image to attach to QUESTION',
    dropHintExplanation: 'Drop image to attach to EXPLANATION',
    toastImageAttachedQ: 'Question image saved ({size} KB).',
    toastImageAttachedExp: 'Explanation image saved ({size} KB).',
    toastImageRemoved: 'Image removed.',
  },
};

let currentLocale = localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'lv';

export function getLocale() {
  return currentLocale;
}

export function setLocale(locale) {
  currentLocale = locale === 'en' ? 'en' : 'lv';
  localStorage.setItem(STORAGE_KEY, currentLocale);
  document.documentElement.lang = currentLocale;
  applyStaticTranslations();
}

export function toggleLocale() {
  setLocale(currentLocale === 'lv' ? 'en' : 'lv');
  return currentLocale;
}

export function t(key, params = {}) {
  const table = DICT[currentLocale] || DICT.lv;
  let str = table[key] ?? DICT.en[key] ?? key;

  for (const [k, v] of Object.entries(params)) {
    str = str.replaceAll(`{${k}}`, String(v));
  }
  return str;
}

export function applyStaticTranslations() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(key);
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key) el.setAttribute('placeholder', t(key));
  });

  const toggleBtn = document.getElementById('langToggleBtn');
  if (toggleBtn) {
    toggleBtn.textContent = currentLocale.toUpperCase();
  }
}