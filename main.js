'use strict';

const { app, BrowserWindow, ipcMain, protocol, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');

// ---------------------------------------------------------------------------
// Paths & Constants
// ---------------------------------------------------------------------------

const BASE_DATA_DIR = app.isPackaged ? app.getPath('userData') : __dirname;
const DECKS_DIR = path.join(BASE_DATA_DIR, 'decks');
const ASSETS_DIR = path.join(DECKS_DIR, 'assets');
const USER_DATA_DIR = path.join(BASE_DATA_DIR, 'user_data');
const PROGRESS_FILE = path.join(USER_DATA_DIR, 'progress.json');

const RENDERER_DIR = path.join(__dirname, 'renderer');
const NODE_MODULES_DIR = path.join(__dirname, 'node_modules');

const APP_SCHEME = 'biorecall-app';
const ASSET_SCHEME = 'biorecall-asset';
const IS_DEV = process.argv.includes('--dev');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

let mainWindow = null;
let decksWatcher = null;
let progressWriteQueue = Promise.resolve();

// ---------------------------------------------------------------------------
// Custom Protocol Registration (MUST run BEFORE app.whenReady)
// ---------------------------------------------------------------------------

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
  {
    scheme: ASSET_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

// ---------------------------------------------------------------------------
// Single Instance Lock
// ---------------------------------------------------------------------------

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

// ---------------------------------------------------------------------------
// Filesystem Helpers
// ---------------------------------------------------------------------------

async function ensureDirectories() {
  await fsp.mkdir(DECKS_DIR, { recursive: true });
  await fsp.mkdir(ASSETS_DIR, { recursive: true });
  await fsp.mkdir(USER_DATA_DIR, { recursive: true });
}

async function atomicWriteFile(targetPath, content) {
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  const tmpPath = path.join(dir, `.${base}.${process.pid}.${Date.now()}.tmp`);

  try {
    await fsp.writeFile(tmpPath, content, 'utf8');
    await fsp.rename(tmpPath, targetPath);
  } catch (err) {
    await fsp.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

async function atomicWriteBuffer(targetPath, buffer) {
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  const tmpPath = path.join(dir, `.${base}.${process.pid}.${Date.now()}.tmp`);

  try {
    await fsp.writeFile(tmpPath, buffer);
    await fsp.rename(tmpPath, targetPath);
  } catch (err) {
    await fsp.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

function sanitizeDeckId(rawId) {
  return String(rawId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function isPathInside(rootDir, candidatePath) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(candidatePath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

async function serveLocalFile(resolvedPath) {
  const stat = await fsp.stat(resolvedPath).catch(() => null);
  if (!stat || !stat.isFile()) {
    return new Response('Not found', { status: 404 });
  }
  const data = await fsp.readFile(resolvedPath);
  return new Response(data, {
    status: 200,
    headers: {
      'Content-Type': getMimeType(resolvedPath),
      'Cache-Control': 'no-cache',
    },
  });
}

function normalizeQuestion(raw, assignedId) {
  const options = Array.isArray(raw.options)
    ? raw.options.map((opt) => String(opt)).filter((opt) => opt.trim().length > 0)
    : [];

  let rawType = 'open';
  if (raw.type === 'mcq') rawType = 'mcq';
  else if (raw.type === 'checkbox') rawType = 'checkbox';

  // Gracefully downgrade optionless mcq/checkbox to "open"
  const effectiveType =
    (rawType === 'mcq' || rawType === 'checkbox') && options.length > 0 ? rawType : 'open';

  let answer;
  if (effectiveType === 'checkbox') {
    if (Array.isArray(raw.answer)) {
      answer = raw.answer.map((a) => String(a).trim()).filter(Boolean);
    } else if (typeof raw.answer === 'string' && raw.answer.trim()) {
      answer = [raw.answer.trim()];
    } else {
      answer = [];
    }
  } else {
    answer = Array.isArray(raw.answer)
      ? raw.answer.map((a) => String(a).trim()).filter(Boolean).join(', ')
      : String(raw.answer ?? '').trim();
  }

  const difficultyNum = Number(raw.difficulty);
  const difficulty =
    Number.isInteger(difficultyNum) && difficultyNum >= 1 && difficultyNum <= 5
      ? difficultyNum
      : 2;

  return {
    id: assignedId,
    type: effectiveType,
    tags: Array.isArray(raw.tags)
      ? raw.tags.map((t) => String(t).trim()).filter(Boolean)
      : [],
    question: String(raw.question ?? '').trim(),
    options: effectiveType === 'open' ? [] : options,
    answer,
    explanation: String(raw.explanation ?? '').trim(),
    question_image:
      typeof raw.question_image === 'string' && raw.question_image.trim()
        ? raw.question_image.trim()
        : null,
    image: typeof raw.image === 'string' && raw.image.trim() ? raw.image.trim() : null,
    difficulty,
  };
}

async function scanDecks() {
  await ensureDirectories();

  const entries = await fsp.readdir(DECKS_DIR, { withFileTypes: true });
  const jsonFiles = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const decks = [];
  const errors = [];

  for (const filename of jsonFiles) {
    const filePath = path.join(DECKS_DIR, filename);
    const stem = path.basename(filename, path.extname(filename));

    try {
      const rawText = await fsp.readFile(filePath, 'utf8');
      const parsed = JSON.parse(rawText);

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Deck root must be a JSON object.');
      }

      const deckId =
        typeof parsed.deck_id === 'string' && parsed.deck_id.trim()
          ? parsed.deck_id.trim()
          : stem;

      const subject =
        typeof parsed.subject === 'string' && parsed.subject.trim()
          ? parsed.subject.trim()
          : 'Uncategorized';

      const title =
        typeof parsed.title === 'string' && parsed.title.trim()
          ? parsed.title.trim()
          : deckId;

      const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];
      const questions = rawQuestions
        .filter((q) => q && typeof q === 'object' && typeof q.question === 'string')
        .map((q, idx) => {
          const fallbackId = `${sanitizeDeckId(deckId) || 'q'}_${String(idx + 1).padStart(3, '0')}`;
          const id = typeof q.id === 'string' && q.id.trim() ? q.id.trim() : fallbackId;
          return normalizeQuestion(q, id);
        });

      decks.push({
        deck_id: deckId,
        subject,
        title,
        questions,
        _file: filename,
      });
    } catch (err) {
      errors.push({
        file: filename,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { decks, errors };
}

async function collectGlobalQuestionIds() {
  const { decks } = await scanDecks();
  const usedIds = new Set();

  for (const deck of decks) {
    for (const q of deck.questions) {
      if (q.id) usedIds.add(q.id);
    }
  }

  return { usedIds, decks };
}

function ensureUniqueQuestionId(candidateId, deckId, existingQuestions, usedIds) {
  const trimmed = typeof candidateId === 'string' ? candidateId.trim() : '';

  if (trimmed && !usedIds.has(trimmed)) {
    usedIds.add(trimmed);
    return trimmed;
  }

  if (trimmed) {
    let suffix = 2;
    while (usedIds.has(`${trimmed}_${suffix}`)) {
      suffix += 1;
    }
    const resolved = `${trimmed}_${suffix}`;
    usedIds.add(resolved);
    return resolved;
  }

  let prefix = sanitizeDeckId(deckId) || 'q';
  if (existingQuestions.length > 0) {
    const match = /^([a-zA-Z0-9-]+)_(\d+)$/.exec(existingQuestions[0].id || '');
    if (match) prefix = match[1];
  }

  let seq = existingQuestions.length + 1;
  let generated = `${prefix}_${String(seq).padStart(3, '0')}`;
  while (usedIds.has(generated)) {
    seq += 1;
    generated = `${prefix}_${String(seq).padStart(3, '0')}`;
  }

  usedIds.add(generated);
  return generated;
}

// ---------------------------------------------------------------------------
// Custom Protocol Handlers
// ---------------------------------------------------------------------------

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, async (request) => {
    try {
      const parsedUrl = new URL(request.url);
      const relativePath = decodeURIComponent(parsedUrl.pathname).replace(/^\/+/, '');
      const resolvedPath = path.resolve(__dirname, relativePath);

      const allowed =
        isPathInside(RENDERER_DIR, resolvedPath) ||
        isPathInside(NODE_MODULES_DIR, resolvedPath);

      if (!allowed) {
        return new Response('Forbidden', { status: 403 });
      }

      return serveLocalFile(resolvedPath);
    } catch {
      return new Response('Bad request', { status: 400 });
    }
  });
}

function registerAssetProtocol() {
  protocol.handle(ASSET_SCHEME, async (request) => {
    try {
      const parsedUrl = new URL(request.url);
      let relativePath = decodeURIComponent(parsedUrl.pathname).replace(/^\/+/, '');

      if (parsedUrl.hostname && parsedUrl.hostname.toLowerCase() !== 'local') {
        relativePath = `${parsedUrl.hostname}/${relativePath}`;
      }

      const resolvedPath = path.resolve(DECKS_DIR, relativePath);

      if (!isPathInside(DECKS_DIR, resolvedPath)) {
        return new Response('Forbidden: path escapes decks directory.', { status: 403 });
      }

      return serveLocalFile(resolvedPath);
    } catch {
      return new Response('Bad asset request.', { status: 400 });
    }
  });
}

// ---------------------------------------------------------------------------
// Live File Watcher for /decks/
// ---------------------------------------------------------------------------

function startDecksWatcher() {
  if (decksWatcher) {
    decksWatcher.close();
    decksWatcher = null;
  }

  let debounceTimer = null;

  try {
    decksWatcher = fs.watch(DECKS_DIR, { persistent: false }, (_eventType, filename) => {
      if (filename && !filename.toLowerCase().endsWith('.json')) return;
      if (filename && filename.startsWith('.')) return;

      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('decks:changed');
        }
      }, 200);
    });
  } catch (err) {
    console.warn('[BioRecall] Could not watch decks directory:', err.message);
  }
}

// ---------------------------------------------------------------------------
// IPC Handlers
// ---------------------------------------------------------------------------

function registerIpcHandlers() {
  ipcMain.handle('decks:getAll', async () => scanDecks());

  ipcMain.handle('progress:get', async () => {
    await ensureDirectories();

    try {
      const raw = await fsp.readFile(PROGRESS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        await atomicWriteFile(PROGRESS_FILE, '{}\n');
        return {};
      }
      const backupPath = `${PROGRESS_FILE}.corrupt.${Date.now()}.bak`;
      await fsp.copyFile(PROGRESS_FILE, backupPath).catch(() => {});
      await atomicWriteFile(PROGRESS_FILE, '{}\n');
      return {};
    }
  });

  ipcMain.handle('progress:save', async (_event, progressObj) => {
    if (!progressObj || typeof progressObj !== 'object' || Array.isArray(progressObj)) {
      throw new Error('progressObj must be a plain JSON object.');
    }

    await ensureDirectories();
    const serialized = `${JSON.stringify(progressObj, null, 2)}\n`;

    progressWriteQueue = progressWriteQueue
      .catch(() => {})
      .then(() => atomicWriteFile(PROGRESS_FILE, serialized));

    await progressWriteQueue;
    return { success: true };
  });

  ipcMain.handle('decks:appendQuestions', async (_event, payload) => {
    const { deckId, newQuestions } = payload || {};

    if (!deckId || typeof deckId !== 'string') {
      throw new Error('A valid target deckId is required.');
    }
    if (!Array.isArray(newQuestions) || newQuestions.length === 0) {
      throw new Error('newQuestions must be a non-empty array.');
    }

    const { usedIds, decks } = await collectGlobalQuestionIds();
    const targetDeck = decks.find((d) => d.deck_id === deckId);

    if (!targetDeck) {
      throw new Error(`Deck "${deckId}" not found in /decks/.`);
    }

    const targetPath = path.join(DECKS_DIR, targetDeck._file);
    if (!isPathInside(DECKS_DIR, targetPath)) {
      throw new Error('Resolved deck path is invalid.');
    }

    const rawOnDisk = JSON.parse(await fsp.readFile(targetPath, 'utf8'));
    if (!Array.isArray(rawOnDisk.questions)) {
      rawOnDisk.questions = [];
    }

    const addedQuestions = [];
    for (const rawQ of newQuestions) {
      if (!rawQ || typeof rawQ !== 'object' || !String(rawQ.question ?? '').trim()) {
        continue;
      }
      const uniqueId = ensureUniqueQuestionId(
        rawQ.id,
        targetDeck.deck_id,
        rawOnDisk.questions,
        usedIds
      );
      const normalized = normalizeQuestion(rawQ, uniqueId);
      rawOnDisk.questions.push(normalized);
      addedQuestions.push(normalized);
    }

    if (addedQuestions.length === 0) {
      throw new Error('No valid questions found to append.');
    }

    await atomicWriteFile(targetPath, `${JSON.stringify(rawOnDisk, null, 2)}\n`);

    return {
      success: true,
      deckId: targetDeck.deck_id,
      addedCount: addedQuestions.length,
      totalCount: rawOnDisk.questions.length,
      addedIds: addedQuestions.map((q) => q.id),
    };
  });

  ipcMain.handle('decks:create', async (_event, payload) => {
    const { deck_id, subject, title, questions = [] } = payload || {};

    const safeDeckId = sanitizeDeckId(deck_id);
    if (!safeDeckId) {
      throw new Error('A valid deck_id (letters, numbers, underscores, or hyphens) is required.');
    }
    if (!title || !String(title).trim()) {
      throw new Error('Deck title is required.');
    }
    if (!Array.isArray(questions)) {
      throw new Error('questions must be an array.');
    }

    await ensureDirectories();

    const targetPath = path.join(DECKS_DIR, `${safeDeckId}.json`);
    if (!isPathInside(DECKS_DIR, targetPath)) {
      throw new Error('Resolved deck path is invalid.');
    }

    const exists = await fsp.access(targetPath).then(() => true).catch(() => false);
    if (exists) {
      throw new Error(`Deck file "${safeDeckId}.json" already exists.`);
    }

    const { usedIds } = await collectGlobalQuestionIds();
    const normalizedQuestions = [];

    for (const rawQ of questions) {
      if (!rawQ || typeof rawQ !== 'object' || !String(rawQ.question ?? '').trim()) {
        continue;
      }
      const uniqueId = ensureUniqueQuestionId(
        rawQ.id,
        safeDeckId,
        normalizedQuestions,
        usedIds
      );
      normalizedQuestions.push(normalizeQuestion(rawQ, uniqueId));
    }

    const deckObj = {
      deck_id: safeDeckId,
      subject: String(subject || 'Uncategorized').trim(),
      title: String(title).trim(),
      questions: normalizedQuestions,
    };

    await atomicWriteFile(targetPath, `${JSON.stringify(deckObj, null, 2)}\n`);

    return {
      success: true,
      deck: { ...deckObj, _file: `${safeDeckId}.json` },
    };
  });
  ipcMain.handle('decks:attachImage', async (_event, payload) => {
    const { deckId, questionId, target = 'image', bytes, ext = 'webp' } = payload || {};

    if (!deckId || !questionId) {
      throw new Error('deckId and questionId are required.');
    }
    if (target !== 'image' && target !== 'question_image') {
      throw new Error('target must be "image" or "question_image".');
    }

    const safeExt = String(ext).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!['webp', 'png', 'jpg', 'jpeg', 'gif', 'svg'].includes(safeExt)) {
      throw new Error(`Unsupported image extension: ${ext}`);
    }

    const buffer = Buffer.from(bytes);
    if (!buffer || buffer.length === 0) {
      throw new Error('Image buffer is empty.');
    }

    const { decks } = await scanDecks();
    const targetDeck = decks.find((d) => d.deck_id === deckId);
    if (!targetDeck) {
      throw new Error(`Deck "${deckId}" not found.`);
    }

    const deckPath = path.join(DECKS_DIR, targetDeck._file);
    if (!isPathInside(DECKS_DIR, deckPath)) {
      throw new Error('Resolved deck path is invalid.');
    }

    const rawOnDisk = JSON.parse(await fsp.readFile(deckPath, 'utf8'));
    if (!Array.isArray(rawOnDisk.questions)) {
      throw new Error('Deck contains no questions array.');
    }

    const safeDeckId = sanitizeDeckId(targetDeck.deck_id) || 'deck';
    const qIndex = rawOnDisk.questions.findIndex((q, idx) => {
      const fallbackId = `${safeDeckId}_${String(idx + 1).padStart(3, '0')}`;
      const effectiveId = typeof q?.id === 'string' && q.id.trim() ? q.id.trim() : fallbackId;
      return effectiveId === questionId;
    });

    if (qIndex === -1) {
      throw new Error(`Question "${questionId}" not found in deck "${deckId}".`);
    }

    const safeQId = sanitizeDeckId(questionId) || `q_${qIndex + 1}`;
    const suffix = target === 'question_image' ? '_q' : '';
    const filename = `${safeQId}${suffix}.${safeExt}`;

    const deckAssetDir = path.join(ASSETS_DIR, safeDeckId);
    await fsp.mkdir(deckAssetDir, { recursive: true });

    const assetPath = path.join(deckAssetDir, filename);
    if (!isPathInside(ASSETS_DIR, assetPath)) {
      throw new Error('Resolved asset path is invalid.');
    }

    await atomicWriteBuffer(assetPath, buffer);

    const relativePath = `assets/${safeDeckId}/${filename}`;
    if (!rawOnDisk.questions[qIndex].id) {
      rawOnDisk.questions[qIndex].id = questionId;
    }
    rawOnDisk.questions[qIndex][target] = relativePath;

    await atomicWriteFile(deckPath, `${JSON.stringify(rawOnDisk, null, 2)}\n`);

    return {
      success: true,
      relativePath,
      target,
    };
  });

  ipcMain.handle('decks:removeImage', async (_event, payload) => {
    const { deckId, questionId, target = 'image' } = payload || {};

    if (!deckId || !questionId) {
      throw new Error('deckId and questionId are required.');
    }
    if (target !== 'image' && target !== 'question_image') {
      throw new Error('target must be "image" or "question_image".');
    }

    const { decks } = await scanDecks();
    const targetDeck = decks.find((d) => d.deck_id === deckId);
    if (!targetDeck) {
      throw new Error(`Deck "${deckId}" not found.`);
    }

    const deckPath = path.join(DECKS_DIR, targetDeck._file);
    const rawOnDisk = JSON.parse(await fsp.readFile(deckPath, 'utf8'));
    const safeDeckId = sanitizeDeckId(targetDeck.deck_id) || 'deck';

    const qIndex = (rawOnDisk.questions || []).findIndex((q, idx) => {
      const fallbackId = `${safeDeckId}_${String(idx + 1).padStart(3, '0')}`;
      const effectiveId = typeof q?.id === 'string' && q.id.trim() ? q.id.trim() : fallbackId;
      return effectiveId === questionId;
    });

    if (qIndex === -1) {
      throw new Error(`Question "${questionId}" not found.`);
    }

    const oldPath = rawOnDisk.questions[qIndex][target];
    rawOnDisk.questions[qIndex][target] = null;

    await atomicWriteFile(deckPath, `${JSON.stringify(rawOnDisk, null, 2)}\n`);

    // Delete orphaned image file only if no other question in this deck references it
    if (typeof oldPath === 'string' && oldPath.trim()) {
      const stillReferenced = rawOnDisk.questions.some(
        (q) => q.image === oldPath || q.question_image === oldPath
      );
      if (!stillReferenced) {
        const resolvedOld = path.resolve(DECKS_DIR, oldPath);
        if (isPathInside(ASSETS_DIR, resolvedOld)) {
          await fsp.unlink(resolvedOld).catch(() => {});
        }
      }
    }

    return { success: true, target };
  });
  ipcMain.handle('decks:openFolder', async () => {
    await ensureDirectories();
    const errorMessage = await shell.openPath(DECKS_DIR);
    return {
      success: errorMessage === '',
      error: errorMessage || null,
      path: DECKS_DIR,
    };
  });
}

// ---------------------------------------------------------------------------
// Window Lifecycle
// ---------------------------------------------------------------------------

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 860,
    minHeight: 620,
    backgroundColor: '#0d0f13',
    title: 'BioRecall',
    autoHideMenuBar: true,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${APP_SCHEME}://`)) {
      event.preventDefault();
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, code, desc, url) => {
    console.error(`[BioRecall] Failed to load ${url} (${code}): ${desc}`);
  });

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) {
      console.error(`[Renderer] ${message} (${sourceId}:${line})`);
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (IS_DEV) {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(`${APP_SCHEME}://local/renderer/index.html`);
}

app.whenReady().then(async () => {
  await ensureDirectories();
  registerAppProtocol();
  registerAssetProtocol();
  registerIpcHandlers();
  createMainWindow();
  startDecksWatcher();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (decksWatcher) {
    decksWatcher.close();
    decksWatcher = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});