/**
 * gameEngine.js — Pure game logic, NO React, NO DOM.
 *
 * Keeping this module framework-free means:
 *   • Easy to unit-test
 *   • Same code can run server-side (e.g. validating leaderboard submissions)
 *   • Swappable UI layer
 */
(function (global) {
  'use strict';

  const TOTAL_ROUNDS = 10;
  const EARTH_RADIUS_KM = 6371;

  // Country dataset. id = ISO 3166-1 numeric (matches world-atlas topojson ids).
  const COUNTRIES = Object.freeze([
    // ── Americas ──────────────────────────────────────────────────────
    { name: "Brazil",           id: 76,  lat: -15.7, lon:  -47.9 },
    { name: "Argentina",        id: 32,  lat: -38.4, lon:  -63.6 },
    { name: "Colombia",         id: 170, lat:   4.1, lon:  -72.3 },
    { name: "Venezuela",        id: 862, lat:   8.0, lon:  -66.2 },
    { name: "Peru",             id: 604, lat:  -9.2, lon:  -75.0 },
    { name: "Chile",            id: 152, lat: -35.7, lon:  -71.5 },
    { name: "Bolivia",          id: 68,  lat: -16.3, lon:  -63.6 },
    { name: "Ecuador",          id: 218, lat:  -1.8, lon:  -78.2 },
    { name: "Paraguay",         id: 600, lat: -23.4, lon:  -58.4 },
    { name: "Uruguay",          id: 858, lat: -33.0, lon:  -56.0 },

    // ── Europe ────────────────────────────────────────────────────────
    { name: "France",           id: 250, lat:  46.2, lon:    2.2 },
    { name: "Germany",          id: 276, lat:  51.2, lon:   10.5 },
    { name: "Spain",            id: 724, lat:  40.5, lon:   -3.7 },
    { name: "Italy",            id: 380, lat:  41.9, lon:   12.6 },
    { name: "Norway",           id: 578, lat:  60.5, lon:    8.5 },
    { name: "Sweden",           id: 752, lat:  62.0, lon:   15.6 },
    { name: "Poland",           id: 616, lat:  51.9, lon:   19.1 },
    { name: "Ukraine",          id: 804, lat:  48.4, lon:   31.2 },
    { name: "Romania",          id: 642, lat:  45.9, lon:   24.9 },
    { name: "Hungary",          id: 348, lat:  47.2, lon:   19.5 },
    { name: "Portugal",         id: 620, lat:  39.6, lon:   -8.0 },
    { name: "Greece",           id: 300, lat:  39.1, lon:   21.8 },
    { name: "Finland",          id: 246, lat:  64.0, lon:   26.0 },
    { name: "Belarus",          id: 112, lat:  53.7, lon:   28.0 },

    // ── Africa ────────────────────────────────────────────────────────
    { name: "Egypt",            id: 818, lat:  26.8, lon:   30.8 },
    { name: "South Africa",     id: 710, lat: -28.5, lon:   24.7 },
    { name: "Nigeria",          id: 566, lat:   9.1, lon:    8.7 },
    { name: "Morocco",          id: 504, lat:  31.8, lon:   -7.1 },
    { name: "Algeria",          id: 12,  lat:  28.0, lon:    2.6 },
    { name: "Libya",            id: 434, lat:  26.3, lon:   17.2 },
    { name: "Ethiopia",         id: 231, lat:   8.6, lon:   39.6 },
    { name: "Tanzania",         id: 834, lat:  -6.4, lon:   34.9 },
    { name: "Kenya",            id: 404, lat:   0.0, lon:   38.0 },
    { name: "Mozambique",       id: 508, lat: -18.7, lon:   35.5 },
    { name: "Angola",           id: 24,  lat: -11.2, lon:   17.9 },
    { name: "Madagascar",       id: 450, lat: -18.8, lon:   46.9 },
    { name: "Zimbabwe",         id: 716, lat: -19.0, lon:   29.9 },
    { name: "Zambia",           id: 894, lat: -13.1, lon:   27.8 },
    { name: "Ghana",            id: 288, lat:   7.9, lon:   -1.0 },
    { name: "Cameroon",         id: 120, lat:   3.9, lon:   11.5 },
    { name: "Mali",             id: 466, lat:  17.6, lon:   -3.0 },
    { name: "Niger",            id: 562, lat:  17.6, lon:    8.1 },
    { name: "Chad",             id: 148, lat:  15.5, lon:   18.7 },

    // ── Middle East & Central Asia ────────────────────────────────────
    { name: "Saudi Arabia",     id: 682, lat:  24.7, lon:   45.1 },
    { name: "Turkey",           id: 792, lat:  38.9, lon:   35.2 },
    { name: "Iran",             id: 364, lat:  32.4, lon:   53.7 },
    { name: "Iraq",             id: 368, lat:  33.2, lon:   43.7 },
    { name: "Syria",            id: 760, lat:  34.8, lon:   38.5 },
    { name: "Yemen",            id: 887, lat:  15.6, lon:   48.5 },
    { name: "Oman",             id: 512, lat:  21.0, lon:   57.0 },
    { name: "Kazakhstan",       id: 398, lat:  48.0, lon:   67.0 },
    { name: "Uzbekistan",       id: 860, lat:  41.4, lon:   63.9 },
    { name: "Afghanistan",      id: 4,   lat:  33.9, lon:   67.7 },

    // ── Asia-Pacific ──────────────────────────────────────────────────
    { name: "Japan",            id: 392, lat:  35.7, lon:  139.7 },
    { name: "Australia",        id: 36,  lat: -25.3, lon:  133.8 },
    { name: "New Zealand",      id: 554, lat: -41.3, lon:  172.5 },
    { name: "Indonesia",        id: 360, lat:  -0.8, lon:  113.9 },
    { name: "Pakistan",         id: 586, lat:  30.4, lon:   69.3 },
    { name: "Myanmar",          id: 104, lat:  17.1, lon:   96.0 },
    { name: "Thailand",         id: 764, lat:  15.0, lon:  101.0 },
    { name: "Vietnam",          id: 704, lat:  14.1, lon:  108.3 },
    { name: "Malaysia",         id: 458, lat:   2.5, lon:  112.5 },
    { name: "Philippines",      id: 608, lat:  12.9, lon:  121.8 },
    { name: "Mongolia",         id: 496, lat:  46.8, lon:  103.8 },
    { name: "Papua New Guinea", id: 598, lat:  -6.3, lon:  143.9 },
  ]);

  // Cryptographic shuffle — replaces Math.random() for slightly better
  // unpredictability and to keep the future leaderboard fairer.
  function shuffle(arr) {
    const a = arr.slice();
    const rand = (typeof crypto !== 'undefined' && crypto.getRandomValues)
      ? () => {
          const buf = new Uint32Array(1);
          crypto.getRandomValues(buf);
          return buf[0] / 0x100000000;
        }
      : Math.random;
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // Great-circle distance in km (haversine).
  function haversine(lat1, lon1, lat2, lon2) {
    const toRad = x => x * Math.PI / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2
            + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2))
            * Math.sin(dLon / 2) ** 2;
    return EARTH_RADIUS_KM * 2 * Math.asin(Math.sqrt(a));
  }

  // Score = exponential decay; ~1000 at 0 km, ~0 at 10000 km.
  function calcScore(distKm) {
    return Math.round(1000 * Math.exp(-distKm / 2500));
  }

  // Player rank from total score.
  function gradeScore(total) {
    const max = TOTAL_ROUNDS * 1000;
    const pct = total / max;
    if (pct > 0.85) return "World Explorer";
    if (pct > 0.65) return "Cartographer";
    if (pct > 0.45) return "Traveler";
    if (pct > 0.25) return "Wanderer";
    return "Lost at Sea";
  }

  // Initial state factory. UI layer drives this through reducer-ish actions.
  function createInitialState() {
    return {
      phase: 'playing',          // 'playing' | 'result' | 'gameover'
      round: 1,
      score: 0,
      countries: shuffle(COUNTRIES).slice(0, TOTAL_ROUNDS),
      targetIdx: 0,
      lastGuess: null,           // { lat, lon, featureId, isCorrect, distKm, points }
      // History feeds future leaderboard:
      history: [],               // [{ countryId, countryName, distKm, points, isCorrect, ts }]
      sessionId: cryptoId(),     // stable per game; useful for leaderboard submissions
      startedAt: Date.now(),
    };
  }

  function cryptoId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return 'sess-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
  }

  // Score one guess. Pure function — given (target, lat, lon, featureId), returns guess result.
  function evaluateGuess(target, lat, lon, featureId) {
    const distKm   = haversine(lat, lon, target.lat, target.lon);
    const isCorrect = featureId === target.id;
    const points   = isCorrect ? 1000 : calcScore(distKm); // exact-match bonus floor
    return {
      lat, lon, featureId,
      isCorrect,
      distKm: Math.round(distKm),
      points,
    };
  }

  function reducer(state, action) {
    switch (action.type) {
      case 'GUESS': {
        if (state.phase !== 'playing') return state;
        const target = state.countries[state.targetIdx];
        const guess = evaluateGuess(target, action.lat, action.lon, action.featureId);
        return {
          ...state,
          phase: 'result',
          score: state.score + guess.points,
          lastGuess: guess,
          history: [...state.history, {
            countryId:   target.id,
            countryName: target.name,
            distKm:      guess.distKm,
            points:      guess.points,
            isCorrect:   guess.isCorrect,
            ts:          Date.now(),
          }],
        };
      }
      case 'SKIP': {
        if (state.phase !== 'playing') return state;
        const target = state.countries[state.targetIdx];
        return {
          ...state,
          phase: 'result',
          lastGuess: {
            lat: target.lat, lon: target.lon, featureId: target.id,
            isCorrect: false, distKm: 0, points: 0,
          },
          history: [...state.history, {
            countryId:   target.id,
            countryName: target.name,
            distKm:      null,
            points:      0,
            isCorrect:   false,
            skipped:     true,
            ts:          Date.now(),
          }],
        };
      }
      case 'NEXT': {
        if (state.phase !== 'result') return state;
        if (state.targetIdx >= TOTAL_ROUNDS - 1) {
          return { ...state, phase: 'gameover', endedAt: Date.now() };
        }
        return {
          ...state,
          phase: 'playing',
          round: state.round + 1,
          targetIdx: state.targetIdx + 1,
          lastGuess: null,
        };
      }
      case 'RESTART':
        return createInitialState();
      default:
        return state;
    }
  }

  // Public API
  global.GameEngine = Object.freeze({
    TOTAL_ROUNDS,
    COUNTRIES,
    shuffle,
    haversine,
    calcScore,
    gradeScore,
    evaluateGuess,
    createInitialState,
    reducer,
  });
})(window);
