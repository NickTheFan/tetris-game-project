/* ============================================================
   TetrisDB — SQLite в браузере (sql.js + IndexedDB), auth, games
   ============================================================ */
window.TetrisDB = (function () {
  'use strict';

  const SQLJS_VERSION = '1.10.2';
  const SQLJS_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/' + SQLJS_VERSION + '/';
  const DB_NAME = 'tetris.db';
  const IDB_NAME = 'tetris-sqlite';
  const IDB_STORE = 'files';
  const SESSION_KEY = 'tetris_current_user';
  const USERNAME_MAX = 30;

  let SQL = null;
  let db = null;
  let initPromise = null;

  /* ---------- IndexedDB ---------- */
  function openIDB() {
    return new Promise(function (resolve, reject) {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  async function idbGet(key) {
    const idb = await openIDB();
    return new Promise(function (resolve, reject) {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = function () { resolve(req.result || null); };
      req.onerror = function () { reject(req.error); };
    });
  }

  async function idbSet(key, val) {
    const idb = await openIDB();
    return new Promise(function (resolve, reject) {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(val, key);
      tx.oncomplete = function () { resolve(); };
      tx.onerror = function () { reject(tx.error); };
    });
  }

  /* ---------- Init ---------- */
  async function init() {
    if (initPromise) return initPromise;
    initPromise = (async function () {
      if (typeof window.initSqlJs !== 'function') {
        throw new Error('sql.js не загружен. Проверьте интернет.');
      }
      SQL = await window.initSqlJs({ locateFile: function (f) { return SQLJS_BASE + f; } });
      const existing = await idbGet(DB_NAME);
      if (existing) {
        db = new SQL.Database(new Uint8Array(existing));
      } else {
        db = new SQL.Database();
      }
      createSchema();
      await persist();
      return true;
    })();
    return initPromise;
  }

  function createSchema() {
    db.run('CREATE TABLE IF NOT EXISTS users (' +
      'id INTEGER PRIMARY KEY AUTOINCREMENT,' +
      'email TEXT UNIQUE NOT NULL,' +
      'name TEXT NOT NULL,' +
      'password_hash TEXT NOT NULL,' +
      'salt TEXT NOT NULL,' +
      'created_at INTEGER NOT NULL)');
    db.run('CREATE TABLE IF NOT EXISTS games (' +
      'id INTEGER PRIMARY KEY AUTOINCREMENT,' +
      'user_id INTEGER,' +
      'player_name TEXT NOT NULL,' +
      'score INTEGER NOT NULL,' +
      'difficulty TEXT NOT NULL,' +
      'lines INTEGER NOT NULL DEFAULT 0,' +
      'level INTEGER NOT NULL DEFAULT 1,' +
      'played_at INTEGER NOT NULL)');
    db.run('CREATE TABLE IF NOT EXISTS user_settings (' +
      'user_id INTEGER PRIMARY KEY,' +
      'difficulty TEXT NOT NULL,' +
      'theme TEXT NOT NULL)');
  }

  async function persist() {
    if (!db) return;
    await idbSet(DB_NAME, db.export());
  }

  /* ---------- Query helpers ---------- */
  function all(sql, params) {
    const stmt = db.prepare(sql);
    if (params) stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return rows;
  }

  function one(sql, params) { return all(sql, params)[0] || null; }

  async function run(sql, params) {
    db.run(sql, params);
    await persist();
  }

  /* ---------- Password hashing (PBKDF2-SHA256) ---------- */
  function toB64(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s);
  }

  function randomSalt() {
    const u8 = new Uint8Array(16);
    crypto.getRandomValues(u8);
    return toB64(u8);
  }

  async function hashPassword(password, saltB64) {
    const enc = new TextEncoder();
    const saltBytes = Uint8Array.from(atob(saltB64), c => c.charCodeAt(0));
    const keyMaterial = await crypto.subtle.importKey(
      'raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
      keyMaterial, 256
    );
    return toB64(new Uint8Array(bits));
  }

  /* ---------- Auth ---------- */
  function normalizeName(name) {
    return String(name || '').trim().toUpperCase().slice(0, USERNAME_MAX);
  }

  async function register(email, name, password) {
    email = String(email || '').trim().toLowerCase();
    name = normalizeName(name);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Некорректный email');
    if (!name) throw new Error('Введите имя игрока');
    if (password.length < 6) throw new Error('Пароль должен содержать минимум 6 символов');

    const existing = one('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) throw new Error('Этот email уже зарегистрирован');

    const salt = randomSalt();
    const hash = await hashPassword(password, salt);
    await run(
      'INSERT INTO users (email, name, password_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)',
      [email, name, hash, salt, Date.now()]
    );
    return one('SELECT id, email, name FROM users WHERE email = ?', [email]);
  }

  async function login(email, password) {
    email = String(email || '').trim().toLowerCase();
    const user = one('SELECT * FROM users WHERE email = ?', [email]);
    if (!user) throw new Error('Пользователь с таким email не найден');
    const hash = await hashPassword(password, user.salt);
    if (hash !== user.password_hash) throw new Error('Неверный пароль');
    return { id: user.id, email: user.email, name: user.name };
  }

  function setCurrentUser(user) {
    if (user) localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    else localStorage.removeItem(SESSION_KEY);
  }

  function getCurrentUser() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const u = JSON.parse(raw);
      if (db) {
        const fresh = one('SELECT id, email, name FROM users WHERE id = ?', [u.id]);
        if (!fresh) { setCurrentUser(null); return null; }
        setCurrentUser(fresh);
        return fresh;
      }
      return u;
    } catch (e) { return null; }
  }

  /* ---------- Games ---------- */
  async function addGame(userId, playerName, score, difficulty, lines, level) {
    const name = normalizeName(playerName) || 'ИГРОК';
    await run(
      'INSERT INTO games (user_id, player_name, score, difficulty, lines, level, played_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?)',
      [userId || null, name, score, difficulty, lines || 0, level || 1, Date.now()]
    );
  }

  function getTopScores(limit) {
    return all(
      'SELECT id, user_id, player_name, score, difficulty, lines, level, played_at ' +
      'FROM games ORDER BY score DESC LIMIT ?',
      [limit || 100]
    );
  }

  function getRecentGames(limit) {
    return all(
      'SELECT id, user_id, player_name, score, difficulty, lines, level, played_at ' +
      'FROM games ORDER BY played_at DESC LIMIT ?',
      [limit || 100]
    );
  }

  function getUserGames(userId, limit) {
    return all(
      'SELECT id, score, difficulty, lines, level, played_at FROM games ' +
      'WHERE user_id = ? ORDER BY played_at DESC LIMIT ?',
      [userId, limit || 50]
    );
  }

  function getUserStats(userId) {
    return {
      totalGames: one('SELECT COUNT(*) AS c FROM games WHERE user_id = ?', [userId]).c || 0,
      bestScore: one('SELECT MAX(score) AS m FROM games WHERE user_id = ?', [userId]).m || 0,
      totalLines: one('SELECT SUM(lines) AS s FROM games WHERE user_id = ?', [userId]).s || 0,
      avgScore: Math.round(one('SELECT AVG(score) AS a FROM games WHERE user_id = ?', [userId]).a || 0)
    };
  }

  function getBestByDifficulty(userId) {
    const rows = all(
      'SELECT difficulty, MAX(score) AS best FROM games WHERE user_id = ? GROUP BY difficulty',
      [userId]
    );
    const out = {};
    rows.forEach(function (r) { out[r.difficulty] = r.best; });
    return out;
  }

  function getGlobalBest() {
    const r = one('SELECT MAX(score) AS m FROM games');
    return (r && r.m) || 0;
  }

  /* ---------- Settings ---------- */
  async function saveUserSettings(userId, difficulty, theme) {
    const existing = one('SELECT user_id FROM user_settings WHERE user_id = ?', [userId]);
    if (existing) {
      await run('UPDATE user_settings SET difficulty = ?, theme = ? WHERE user_id = ?',
        [difficulty, theme, userId]);
    } else {
      await run('INSERT INTO user_settings (user_id, difficulty, theme) VALUES (?, ?, ?)',
        [userId, difficulty, theme]);
    }
  }

  function getUserSettings(userId) {
    return one('SELECT difficulty, theme FROM user_settings WHERE user_id = ?', [userId]);
  }

  /* ---------- Admin ---------- */
  async function clearAllGames() { await run('DELETE FROM games'); }

  async function deleteUser(userId) {
    await run('DELETE FROM games WHERE user_id = ?', [userId]);
    await run('DELETE FROM user_settings WHERE user_id = ?', [userId]);
    await run('DELETE FROM users WHERE id = ?', [userId]);
    setCurrentUser(null);
  }

  return {
    init,
    register, login,
    setCurrentUser, getCurrentUser,
    addGame, getTopScores, getRecentGames,
    getUserGames, getUserStats, getBestByDifficulty, getGlobalBest,
    saveUserSettings, getUserSettings,
    clearAllGames, deleteUser,
    normalizeName,
    USERNAME_MAX
  };
})();