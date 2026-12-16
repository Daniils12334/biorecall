'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * @typedef {Object} Question
 * @property {string} id
 * @property {'open' | 'mcq'} type
 * @property {string[]} tags
 * @property {string} question
 * @property {string[]} options
 * @property {string} answer
 * @property {string} explanation
 * @property {string | null} image
 * @property {number} difficulty
 */

/**
 * @typedef {Object} Deck
 * @property {string} deck_id
 * @property {string} subject
 * @property {string} title
 * @property {Question[]} questions
 * @property {string} [_file]
 */

/**
 * @typedef {Object} ProgressEntry
 * @property {number} attempts
 * @property {number} correct
 * @property {number} wrong
 * @property {0 | 1 | 2} mastery_level
 * @property {string} last_seen
 * @property {number} [streak]
 */

/**
 * Builds a safe custom-protocol URL for an image relative to /decks/.
 * Example: "assets/mikrobiol_lekcija6/halobacterium.png"
 *       -> "biorecall-asset://local/assets/mikrobiol_lekcija6/halobacterium.png"
 * @param {string | null | undefined} relativePath
 * @returns {string | null}
 */
function buildAssetUrl(relativePath) {
  if (!relativePath || typeof relativePath !== 'string') return null;
  const normalized = relativePath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return null;

  const encoded = normalized
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');

  return `biorecall-asset://local/${encoded}`;
}

const api = Object.freeze({
  /**
   * Scans decks/*.json and returns parsed decks plus non-fatal parse errors.
   * @returns {Promise<{ decks: Deck[], errors: Array<{ file: string, message: string }> }>}
   */
  getDecks: () => ipcRenderer.invoke('decks:getAll'),

  /**
   * Reads user_data/progress.json (auto-creating {} if missing).
   * @returns {Promise<Record<string, ProgressEntry>>}
   */
  getProgress: () => ipcRenderer.invoke('progress:get'),

  /**
   * Atomically persists the full progress map to user_data/progress.json.
   * @param {Record<string, ProgressEntry>} progressObj
   * @returns {Promise<{ success: boolean }>}
   */
  saveProgress: (progressObj) => ipcRenderer.invoke('progress:save', progressObj),

  /**
   * Appends validated questions to an existing deck with globally unique IDs.
   * @param {{ deckId: string, newQuestions: Partial<Question>[] }} params
   * @returns {Promise<{ success: boolean, deckId: string, addedCount: number, totalCount: number, addedIds: string[] }>}
   */
  appendQuestions: ({ deckId, newQuestions }) =>
    ipcRenderer.invoke('decks:appendQuestions', { deckId, newQuestions }),

  /**
   * Creates a new deck .json file inside /decks/.
   * @param {{ deck_id: string, subject: string, title: string, questions: Partial<Question>[] }} params
   * @returns {Promise<{ success: boolean, deck: Deck }>}
   */
  createDeck: ({ deck_id, subject, title, questions }) =>
    ipcRenderer.invoke('decks:create', { deck_id, subject, title, questions }),

  /**
   * Writes an image file into the deck's assets/ directory and updates the
   * question's `image` field with the deck-relative path.
   *
   * @param {{
   *   deckId: string,
   *   questionId: string,
   *   target: 'question' | 'answer' | 'explanation',
   *   bytes: Uint8Array | ArrayBuffer | number[],
   *   ext: string
   * }} params
   * @returns {Promise<{
   *   success: boolean,
   *   deckId: string,
   *   questionId: string,
   *   target: string,
   *   relativePath: string,
   *   assetUrl: string
   * }>}
   */
  attachImage: ({ deckId, questionId, target, bytes, ext }) =>
    ipcRenderer.invoke('decks:attachImage', { deckId, questionId, target, bytes, ext }),

  /**
   * Removes an attached image from a question and deletes the file on disk
   * (if no other question references it). Sets the question's `image` to null.
   *
   * @param {{
   *   deckId: string,
   *   questionId: string,
   *   target: 'question' | 'answer' | 'explanation'
   * }} params
   * @returns {Promise<{
   *   success: boolean,
   *   deckId: string,
   *   questionId: string,
   *   target: string,
   *   fileDeleted: boolean
   * }>}
   */
  removeImage: ({ deckId, questionId, target }) =>
    ipcRenderer.invoke('decks:removeImage', { deckId, questionId, target }),

  /**
   * Opens the local /decks/ directory in the OS file explorer.
   * @returns {Promise<{ success: boolean, error: string | null, path: string }>}
   */
  openDecksFolder: () => ipcRenderer.invoke('decks:openFolder'),

  /**
   * Subscribes to live filesystem changes inside /decks/.
   * Returns an unsubscribe function to prevent listener leaks.
   * @param {() => void} callback
   * @returns {() => void}
   */
  onDecksChanged: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = () => callback();
    ipcRenderer.on('decks:changed', listener);
    return () => ipcRenderer.removeListener('decks:changed', listener);
  },

  /**
   * Converts a deck-relative image path into a biorecall-asset:// URL.
   */
  resolveAssetUrl: buildAssetUrl,
});

contextBridge.exposeInMainWorld('api', api);