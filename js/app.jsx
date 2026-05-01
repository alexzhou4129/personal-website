/* app.jsx — UI layer. Game logic lives in GameEngine; layout state here. */

const { useState, useEffect, useRef, useReducer, useCallback } = React;

const CYCLE_NAMES = [
  "Brazil","Argentina","Colombia","Venezuela","Peru","Chile","Bolivia",
  "Ecuador","Paraguay","Uruguay","France","Germany","Spain","Italy",
  "Norway","Sweden","Poland","Ukraine","Romania","Hungary","Portugal",
  "Greece","Finland","Belarus","Egypt","South Africa","Nigeria","Morocco",
  "Algeria","Libya","Ethiopia","Tanzania","Kenya","Mozambique","Angola",
  "Madagascar","Zimbabwe","Zambia","Ghana","Cameroon","Mali","Niger","Chad",
  "Saudi Arabia","Turkey","Iran","Iraq","Syria","Yemen","Oman","Kazakhstan",
  "Uzbekistan","Afghanistan","Japan","Australia","New Zealand","Indonesia",
  "Pakistan","Myanmar","Thailand","Vietnam","Malaysia","Philippines",
  "Mongolia","Papua New Guinea",
];

// ─── Endless cycling hook ─────────────────────────────────────────────────────
function useCyclingName(running) {
  const [name,    setName]    = useState(CYCLE_NAMES[0]);
  const [visible, setVisible] = useState(true);
  const timerRef = useRef(null);

  useEffect(() => {
    if (!running) return;
    const TICK = 900; // slow, deliberate cycling
    function tick() {
      // Fade out → swap name → fade in
      setVisible(false);
      timerRef.current = setTimeout(() => {
        setName(prev => {
          const pool = CYCLE_NAMES.filter(n => n !== prev);
          return pool[Math.floor(Math.random() * pool.length)];
        });
        setVisible(true);
        timerRef.current = setTimeout(tick, TICK);
      }, 260); // crossfade gap
    }
    timerRef.current = setTimeout(tick, TICK);
    return () => clearTimeout(timerRef.current);
  }, [running]);

  return { name, visible };
}

// ─── Center lobby card ────────────────────────────────────────────────────────
function CenterCard({ onGo, exiting }) {
  const { name, visible } = useCyclingName(true);

  return (
    <div className={`center-card-wrap${exiting ? ' exiting' : ''}`}>
      <div className="center-card">
        <div className="cc-where">Where is</div>
        <div className={`cc-country cycling${visible ? ' cc-visible' : ' cc-hidden'}`}>{name}</div>
        <div className="cc-divider"></div>
        <button className="btn-go" onClick={onGo}>Go →</button>
      </div>
    </div>
  );
}

// ─── Globe wrapper ─────────────────────────────────────────────────────────────
function Globe({ worldData, target, clickedPoint, clickedFeatureId, isCorrect, phase, onGlobeClick }) {
  const containerRef = useRef(null);
  const apiRef       = useRef(null);
  const onClickRef   = useRef(onGlobeClick);
  useEffect(() => { onClickRef.current = onGlobeClick; });

  useEffect(() => {
    if (!worldData || !containerRef.current) return;
    const api = GlobeRenderer.create({
      container: containerRef.current,
      worldData,
      onClick: (lat, lon, id) => onClickRef.current(lat, lon, id),
    });
    apiRef.current = api;
    return () => api.destroy();
  }, [worldData]);

  useEffect(() => {
    if (!apiRef.current) return;
    apiRef.current.setHighlight({ target, clickedFeatureId, isCorrect, phase });
    apiRef.current.setPin(clickedPoint);
  }, [target, clickedFeatureId, isCorrect, phase, clickedPoint]);

  return (
    <div ref={containerRef} style={{ width: '100%', height: '100%', position: 'relative' }}>
      {!worldData && (
        <div className="globe-loading">
          <div className="loading-ring"></div>
          <span className="loading-text">Loading Earth…</span>
        </div>
      )}
    </div>
  );
}

// ─── Sidebar (shown after lobby) ─────────────────────────────────────────────
function Sidebar({ state, showIntro, onIntroComplete, onNext, onSkip, onRestart, onShowLeaderboard }) {
  const { phase, round, score, lastGuess, countries, targetIdx } = state;
  const target = countries[targetIdx];
  const TOTAL  = GameEngine.TOTAL_ROUNDS;
  const pct    = ((round - 1) / TOTAL) * 100;

  // Per-round intro: slot-machine locks onto target, then reveals game UI.
  const [introKey,    setIntroKey]    = useState(0);
  const [roundIntro,  setRoundIntro]  = useState(true);

  // Reset per-round intro whenever the target changes.
  useEffect(() => {
    setRoundIntro(true);
    setIntroKey(k => k + 1);
  }, [targetIdx]);

  return (
    <div className="sidebar">
      <a href="/" className="home-link">← Home</a>

      {/* Per-round intro inside sidebar (not the center lobby) */}
      {roundIntro && !showIntro && (
        <RoundIntro
          key={introKey}
          targetName={target?.name ?? ''}
          onDone={() => { setRoundIntro(false); onIntroComplete(); }}
        />
      )}

      <div className={`game-ui ${roundIntro && !showIntro ? 'game-ui-hidden' : 'game-ui-visible'}`}>
        {/* Round + score */}
        <div>
          <div className="meta-row">
            <div className="meta-pill">
              <div className="meta-label">Round</div>
              <div className="meta-value">
                {phase === 'gameover' ? TOTAL : round}
                <span style={{fontSize:13,fontWeight:400,color:'var(--text-faint)'}}> / {TOTAL}</span>
              </div>
            </div>
            <div className="meta-pill">
              <div className="meta-label">Score</div>
              <div className="meta-value accent">{score.toLocaleString()}</div>
            </div>
          </div>
          <div style={{height:10}}></div>
          <div className="progress-track">
            <div className="progress-fill" style={{width:`${phase==='gameover'?100:pct}%`}}></div>
          </div>
        </div>

        {/* Target or game over */}
        {phase === 'gameover' ? (
          <GameOverCard score={score} onRestart={onRestart} onShowLeaderboard={onShowLeaderboard} sessionId={state.sessionId} history={state.history}/>
        ) : (
          <div className="target-card">
            <div className="target-eyebrow">Find this country</div>
            <div className="target-name">
              <span className="target-glow">{target?.name}</span>
            </div>
            <div className="target-hint">
              <div className="hint-pulse"></div>
              Click on the globe · drag to rotate · scroll to zoom
            </div>
          </div>
        )}

        {/* Result */}
        {phase === 'result' && lastGuess && (
          <ResultCard target={target} guess={lastGuess} round={round} onNext={onNext}/>
        )}

        <div className="spacer"></div>

        {phase === 'playing' && (
          <button className="btn-skip" onClick={onSkip}>Give Up / Skip</button>
        )}
      </div>
    </div>
  );
}

// Per-round slot-machine intro (plays inside the sidebar, not the center)
function RoundIntro({ targetName, onDone }) {
  const [displayed, setDisplayed] = useState('');
  const [locked,    setLocked]    = useState(false);
  const frameRef = useRef(null);
  const startRef = useRef(Date.now());

  useEffect(() => {
    const TOTAL_MS = 1600;
    let tickMs = 60;
    function tick() {
      const elapsed = Date.now() - startRef.current;
      if (elapsed >= TOTAL_MS) {
        setDisplayed(targetName);
        setLocked(true);
        setTimeout(() => onDone(), 700);
        return;
      }
      const pool = CYCLE_NAMES.filter(n => n !== targetName);
      setDisplayed(pool[Math.floor(Math.random() * pool.length)]);
      tickMs = 60 + Math.pow(elapsed / TOTAL_MS, 2) * 320;
      frameRef.current = setTimeout(tick, tickMs);
    }
    frameRef.current = setTimeout(tick, tickMs);
    return () => clearTimeout(frameRef.current);
  }, [targetName]);

  return (
    <div className="intro-panel">
      <div className="intro-label">Where is</div>
      <div className={`intro-country ${locked ? 'locked' : 'cycling'}`}>
        {displayed || '…'}
      </div>
      <div className="intro-sub">{locked ? 'Find it on the globe →' : ''}</div>
    </div>
  );
}

function ResultCard({ target, guess, round, onNext }) {
  const { isCorrect, distKm, points } = guess;
  return (
    <div className={`result-card ${isCorrect ? 'correct' : 'wrong'}`}>
      <div className="result-verdict">
        <div className={`verdict-badge ${isCorrect ? 'correct' : 'wrong'}`}>
          {isCorrect ? '✓' : '✕'}
        </div>
        <div>
          <div className={`verdict-label ${isCorrect ? 'correct' : 'wrong'}`}>
            {isCorrect ? 'Correct!' : 'Not quite'}
          </div>
          <div className="verdict-sublabel">
            {isCorrect ? `You found ${target?.name}` : `That was not ${target?.name}`}
          </div>
        </div>
      </div>
      <div className="result-stats">
        <div className="result-stat">
          <div className="stat-label">Distance</div>
          <div className="stat-val">{distKm?.toLocaleString()} <span style={{fontSize:11,fontWeight:400}}>km</span></div>
        </div>
        <div className="result-stat">
          <div className="stat-label">Points</div>
          <div className={`stat-val ${isCorrect ? 'correct' : points > 200 ? '' : 'wrong'}`}>
            +{points.toLocaleString()}
          </div>
        </div>
      </div>
      <button className="btn-next" onClick={onNext}>
        {round >= GameEngine.TOTAL_ROUNDS ? 'See Final Score →' : 'Next Round →'}
      </button>
    </div>
  );
}

function GameOverCard({ score, onRestart, onShowLeaderboard, sessionId, history }) {
  const [name,      setName]      = useState('');
  const [submitted, setSubmitted] = useState(false);

  const submit = async () => {
    await Leaderboard.submit({ name, score, history, sessionId });
    setSubmitted(true);
    onShowLeaderboard?.();
  };

  return (
    <div className="gameover-card">
      <div className="gameover-eyebrow">Game Complete</div>
      <div className="gameover-score">{score.toLocaleString()}</div>
      <div className="gameover-unit">total points</div>
      <div className="gameover-grade">{GameEngine.gradeScore(score)}</div>
      {!submitted ? (
        <div className="submit-row">
          <input className="name-input" type="text" placeholder="Your name"
            value={name} onChange={e => setName(Leaderboard.sanitizeName(e.target.value))} maxLength={24}/>
          <button className="btn-restart" onClick={submit}>Submit</button>
        </div>
      ) : (
        <div className="submit-success">Saved to leaderboard ✓</div>
      )}
      <div className="row-buttons">
        <button className="btn-secondary" onClick={onShowLeaderboard}>Leaderboard</button>
        <button className="btn-restart" onClick={onRestart}>Play Again</button>
      </div>
    </div>
  );
}

function LeaderboardModal({ open, onClose }) {
  const [entries, setEntries] = useState([]);
  useEffect(() => {
    if (!open) return;
    Leaderboard.top(10).then(setEntries);
  }, [open]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Leaderboard</h3>
          <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {entries.length === 0 ? (
          <div className="modal-empty">No scores yet — be the first!</div>
        ) : (
          <ol className="lb-list">
            {entries.map((e, i) => (
              <li key={e.id} className="lb-row">
                <span className="lb-rank">{i + 1}</span>
                <span className="lb-name">{e.name}</span>
                <span className="lb-score">{e.score.toLocaleString()}</span>
              </li>
            ))}
          </ol>
        )}
        <div className="modal-foot-note">Global leaderboard — scores saved across all players.</div>
      </div>
    </div>
  );
}

// ─── App ──────────────────────────────────────────────────────────────────────
// layoutPhase: 'lobby' → 'exiting' → 'game'
function App() {
  const [worldData,    setWorldData]    = useState(null);
  const [worldError,   setWorldError]   = useState(null);
  const [state, dispatch]               = useReducer(GameEngine.reducer, undefined, GameEngine.createInitialState);
  const [showLb,       setShowLb]       = useState(false);
  const [layoutPhase,  setLayoutPhase]  = useState('lobby');  // 'lobby' | 'exiting' | 'game'
  const [guessBlocked, setGuessBlocked] = useState(true);

  useEffect(() => {
    let cancelled = false;
    d3.json('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json')
      .then(data => { if (!cancelled) setWorldData(data); })
      .catch(err  => { if (!cancelled) setWorldError(err.message || 'Failed to load map'); });
    return () => { cancelled = true; };
  }, []);

  const handleGo = () => {
    setLayoutPhase('exiting');
    // Wait for exit animation, then show sidebar
    setTimeout(() => setLayoutPhase('game'), 420);
  };

  const handleGuess = useCallback((lat, lon, featureId) => {
    if (guessBlocked) return;
    dispatch({ type: 'GUESS', lat, lon, featureId });
  }, [guessBlocked]);

  const handleRestart = () => {
    dispatch({ type: 'RESTART' });
    setLayoutPhase('lobby');
    setGuessBlocked(true);
  };

  if (worldError) {
    return <div className="error-screen">Could not load map data: {worldError}</div>;
  }

  const target       = state.countries[state.targetIdx];
  const clickedPoint = state.lastGuess ? { lat: state.lastGuess.lat, lon: state.lastGuess.lon } : null;
  const inLobby      = layoutPhase === 'lobby' || layoutPhase === 'exiting';

  return (
    <>
      {/* Lobby center card */}
      {(layoutPhase === 'lobby' || layoutPhase === 'exiting') && (
        <CenterCard onGo={handleGo} exiting={layoutPhase === 'exiting'} />
      )}

      <div className="layout">
        <div className={`globe-zone${inLobby ? ' dimmed' : ''}`}>
          <Globe
            worldData={worldData}
            target={target}
            clickedPoint={clickedPoint}
            clickedFeatureId={state.lastGuess?.featureId ?? null}
            isCorrect={state.lastGuess?.isCorrect ?? null}
            phase={state.phase}
            onGlobeClick={handleGuess}
          />
        </div>

        {/* Sidebar only shown after lobby */}
        {layoutPhase === 'game' && (
          <Sidebar
            state={state}
            showIntro={false}
            onIntroComplete={() => setGuessBlocked(false)}
            onNext={() => dispatch({ type: 'NEXT' })}
            onSkip={() => dispatch({ type: 'SKIP' })}
            onRestart={handleRestart}
            onShowLeaderboard={() => setShowLb(true)}
          />
        )}
      </div>

      <LeaderboardModal open={showLb} onClose={() => setShowLb(false)}/>
    </>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
