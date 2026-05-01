/**
 * leaderboard.js — Supabase-backed leaderboard with localStorage fallback.
 *
 * Setup (you do this once in the Supabase dashboard):
 *   1. Create a project at supabase.com
 *   2. Run the SQL in the comment below to create the scores table
 *   3. Paste your Project URL and anon key into the two constants below
 *
 * SQL to run in Supabase → SQL Editor:
 * ─────────────────────────────────────────────────────────────
 *   CREATE TABLE scores (
 *     id         UUID        DEFAULT gen_random_uuid() PRIMARY KEY,
 *     name       TEXT        NOT NULL,
 *     score      INTEGER     NOT NULL CHECK (score >= 0 AND score <= 10000),
 *     rounds     INTEGER     NOT NULL DEFAULT 10,
 *     session_id TEXT        UNIQUE,
 *     created_at TIMESTAMPTZ DEFAULT now()
 *   );
 *
 *   ALTER TABLE scores ENABLE ROW LEVEL SECURITY;
 *
 *   -- Anyone can read
 *   CREATE POLICY "public read"   ON scores FOR SELECT USING (true);
 *   -- Anyone can insert (score is validated by the CHECK constraint)
 *   CREATE POLICY "public insert" ON scores FOR INSERT WITH CHECK (true);
 * ─────────────────────────────────────────────────────────────
 *
 * SECURITY NOTES:
 *   • The CHECK constraint on the score column is your server-side guard.
 *   • session_id UNIQUE prevents the same game session being submitted twice.
 *   • Player names are sanitized before insertion.
 *   • Rate-limit submissions via Supabase's built-in rate limiting or a
 *     Postgres trigger if needed.
 */
(function (global) {
  'use strict';

  // ── Supabase config ────────────────────────────────────────────────
  // Replace these with your real values from:
  // supabase.com → your project → Settings → API
  const SUPABASE_URL  = 'YOUR_SUPABASE_URL';        // e.g. https://xyzxyz.supabase.co
  const SUPABASE_ANON = 'YOUR_SUPABASE_ANON_KEY';   // "anon public" key
  const TABLE         = 'scores';

  const STORAGE_KEY  = 'cg_leaderboard_v1';
  const MAX_NAME_LEN = 24;
  const MAX_ENTRIES  = 50;

  // True once both placeholders have been replaced
  const supabaseReady =
    SUPABASE_URL  !== 'YOUR_SUPABASE_URL' &&
    SUPABASE_ANON !== 'YOUR_SUPABASE_ANON_KEY';

  // Lazy Supabase client — only created when first needed
  let _client = null;
  function getClient() {
    if (_client) return _client;
    if (!supabaseReady) return null;
    if (typeof supabase === 'undefined') {
      console.warn('[leaderboard] Supabase SDK not loaded — check the CDN script in game.html');
      return null;
    }
    _client = supabase.createClient(SUPABASE_URL, SUPABASE_ANON);
    return _client;
  }

  // Strip control chars, cap length
  function sanitizeName(raw) {
    if (typeof raw !== 'string') return '';
    return raw
      .replace(/[\x00-\x1F\x7F​-‏ -  -⁯﻿]/g, '')
      .trim()
      .slice(0, MAX_NAME_LEN);
  }

  // ── localStorage fallback ──────────────────────────────────────────
  function readStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }

  function writeStorage(entries) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch (e) {
      console.warn('[leaderboard] localStorage write failed:', e);
    }
  }

  // ── Public API ─────────────────────────────────────────────────────
  // All methods return Promises — drop-in replaceable with any backend.

  async function submit({ name, score, history, sessionId }) {
    const cleanName  = sanitizeName(name) || 'Anonymous';
    const cleanScore = Math.max(0, Math.min(10_000, Math.floor(Number(score) || 0)));
    const payload = {
      name:       cleanName,
      score:      cleanScore,
      rounds:     Array.isArray(history) ? history.length : 0,
      session_id: sessionId || null,
    };

    const client = getClient();
    if (client) {
      const { data, error } = await client
        .from(TABLE)
        .insert(payload)
        .select()
        .single();
      if (!error) return data;
      console.warn('[leaderboard] Supabase insert failed, using localStorage fallback:', error.message);
    }

    // localStorage fallback
    const entry = { ...payload, id: 'local-' + Date.now(), created_at: new Date().toISOString() };
    const all = readStorage();
    all.push(entry);
    all.sort((a, b) => b.score - a.score);
    writeStorage(all.slice(0, MAX_ENTRIES));
    return entry;
  }

  async function top(n = 10) {
    const client = getClient();
    if (client) {
      const { data, error } = await client
        .from(TABLE)
        .select('id, name, score, rounds, created_at')
        .order('score', { ascending: false })
        .limit(Math.min(n, MAX_ENTRIES));
      if (!error) return data;
      console.warn('[leaderboard] Supabase fetch failed, using localStorage fallback:', error.message);
    }
    return readStorage().slice(0, n);
  }

  async function clear() {
    writeStorage([]);
    // Note: clearing Supabase data should be done via the dashboard, not the client.
  }

  global.Leaderboard = Object.freeze({ submit, top, clear, sanitizeName });
})(window);
