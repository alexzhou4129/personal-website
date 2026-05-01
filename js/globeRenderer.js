/**
 * globeRenderer.js — D3 orthographic globe with:
 *   • drag-to-rotate
 *   • scroll-wheel zoom (clamped)
 *   • click-to-guess (distinguished from drag via pixel threshold)
 *   • a hybrid <canvas> background that re-projects with rotation
 *     so the "sky" parallax-spins along with the globe
 *
 * Why canvas for the bg, SVG for the globe?
 *   The background shows ~ thousands of points (graticule, ticks, faint
 *   antipodal echo). Re-rendering them as SVG paths each rAF would torch
 *   the main thread on slower laptops. Canvas keeps drag at 60fps.
 *
 * Public API: GlobeRenderer.create({ container, worldData, onClick, onChange })
 *   returns { setHighlight, setPin, destroy }
 */
(function (global) {
  'use strict';

  const MIN_SCALE_MULT = 0.6;   // zoom-out floor (vs base radius)
  const MAX_SCALE_MULT = 3.5;   // zoom-in ceiling
  const DRAG_THRESHOLD_PX = 4;  // movement above this counts as drag, not click

  function create({ container, worldData, onClick }) {
    const w = container.clientWidth;
    const h = container.clientHeight;
    const baseRadius = Math.min(w, h) * 0.43;

    // ── Sky background canvas (renders behind SVG, rotates with globe) ──
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width  = w;
    skyCanvas.height = h;
    skyCanvas.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
    container.appendChild(skyCanvas);
    const skyCtx = skyCanvas.getContext('2d');

    // ── SVG globe ──
    const svg = d3.select(container)
      .append('svg')
      .attr('width', w).attr('height', h)
      .style('position', 'relative')
      .style('animation', 'fadeIn 0.6s ease');

    const defs = svg.append('defs');

    // Pin glow filter
    const pinGlow = defs.append('filter').attr('id', 'pinGlow')
      .attr('x', '-80%').attr('y', '-80%').attr('width', '260%').attr('height', '260%');
    pinGlow.append('feGaussianBlur').attr('stdDeviation', '3').attr('result', 'blur');
    const pm = pinGlow.append('feMerge');
    pm.append('feMergeNode').attr('in', 'blur');
    pm.append('feMergeNode').attr('in', 'SourceGraphic');

    // Soft drop shadow for the globe
    const shadow = defs.append('filter').attr('id', 'globeShadow')
      .attr('x', '-20%').attr('y', '-20%').attr('width', '140%').attr('height', '140%');
    shadow.append('feGaussianBlur').attr('stdDeviation', '8');

    // Ocean gradient — soft blue for light theme
    const og = defs.append('radialGradient').attr('id', 'oceanGrad')
      .attr('cx', '38%').attr('cy', '32%').attr('r', '70%');
    og.append('stop').attr('offset', '0%').attr('stop-color', 'oklch(94% 0.02 230)');
    og.append('stop').attr('offset', '100%').attr('stop-color', 'oklch(82% 0.05 235)');

    // Projection
    const proj = d3.geoOrthographic()
      .scale(baseRadius)
      .translate([w / 2, h / 2])
      .rotate([20, -20, 0])
      .clipAngle(90);

    const path = d3.geoPath().projection(proj);
    const features = topojson.feature(worldData, worldData.objects.countries);
    const borders  = topojson.mesh(worldData, worldData.objects.countries, (a, b) => a !== b);

    // Globe shadow (soft drop under sphere)
    svg.append('ellipse')
      .attr('cx', w / 2).attr('cy', h / 2 + baseRadius * 0.95)
      .attr('rx', baseRadius * 0.85).attr('ry', baseRadius * 0.08)
      .attr('fill', 'oklch(50% 0.02 240 / 0.18)')
      .attr('filter', 'url(#globeShadow)')
      .attr('class', 'globe-shadow');

    const g = svg.append('g');

    // Ocean
    g.append('path').datum({ type: 'Sphere' })
      .attr('class', 'sphere')
      .attr('fill', 'url(#oceanGrad)')
      .attr('stroke', 'oklch(60% 0.05 235 / 0.45)')
      .attr('stroke-width', 0.8);

    // Globe-surface graticule (subtle)
    g.append('path').datum(d3.geoGraticule()())
      .attr('class', 'graticule-fg')
      .attr('fill', 'none')
      .attr('stroke', 'oklch(70% 0.04 235 / 0.45)')
      .attr('stroke-width', 0.4);

    // Countries
    g.selectAll('.country').data(features.features).enter()
      .append('path').attr('class', 'country')
      .attr('fill', 'oklch(88% 0.025 80)')
      .attr('stroke', 'oklch(72% 0.03 80)')
      .attr('stroke-width', 0.45);

    // Internal borders
    g.append('path').datum(borders)
      .attr('class', 'borders')
      .attr('fill', 'none')
      .attr('stroke', 'oklch(64% 0.035 80 / 0.7)')
      .attr('stroke-width', 0.3);

    // Pin
    const pinG = g.append('g').attr('class', 'pin-group').attr('display', 'none');
    pinG.append('circle').attr('class', 'pin-outer')
      .attr('r', 9).attr('fill', 'oklch(58% 0.2 25 / 0.35)').attr('filter', 'url(#pinGlow)');
    pinG.append('circle').attr('class', 'pin-inner')
      .attr('r', 5).attr('fill', 'oklch(58% 0.2 25)').attr('stroke', 'white').attr('stroke-width', 1.5);

    // Cached state — driven by setHighlight / setPin
    const state = {
      target: null,
      clickedPoint: null,
      clickedFeatureId: null,
      isCorrect: null,
      phase: 'playing',
    };

    // ── Sky background draw ──────────────────────────────────────────
    // Draws latitude/longitude grid lines projected through the same
    // orthographic projection but at a LARGER radius and beyond the
    // clipped horizon — so as the globe rotates, the "atlas grid"
    // around it slides accordingly.
    function drawSky() {
      // Always read live canvas dimensions — the ResizeObserver updates
      // skyCanvas.width/height but the closure-captured w/h go stale.
      const cw = skyCanvas.width, ch = skyCanvas.height;
      const cx = cw / 2, cy = ch / 2;
      skyCtx.clearRect(0, 0, cw, ch);

      // Subtle vignette
      const vignette = skyCtx.createRadialGradient(cx, cy, proj.scale() * 0.7, cx, cy, Math.max(cw, ch) * 0.7);
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, 'rgba(120,130,160,0.07)');
      skyCtx.fillStyle = vignette;
      skyCtx.fillRect(0, 0, cw, ch);

      // Use a SECOND projection at 1.6× scale, no clipping — it shows the
      // "back side" of the globe's coordinate system as a halo of grid lines.
      const skyProj = d3.geoOrthographic()
        .scale(proj.scale() * 1.6)
        .translate([cx, cy])
        .rotate(proj.rotate());
      // No clipAngle — let it draw to the projection's natural edge.

      const skyPath = d3.geoPath(skyProj, skyCtx);

      // Faint outer ring (the "atlas circle")
      skyCtx.beginPath();
      skyCtx.arc(cx, cy, proj.scale() * 1.18, 0, Math.PI * 2);
      skyCtx.strokeStyle = 'oklch(75% 0.025 240 / 0.35)';
      skyCtx.lineWidth = 1;
      skyCtx.stroke();

      skyCtx.beginPath();
      skyCtx.arc(cx, cy, proj.scale() * 1.32, 0, Math.PI * 2);
      skyCtx.strokeStyle = 'oklch(78% 0.02 240 / 0.22)';
      skyCtx.setLineDash([2, 4]);
      skyCtx.stroke();
      skyCtx.setLineDash([]);

      // Compass tick marks at cardinals (rotates via the rotation Y component)
      const rot = proj.rotate();
      const compassR1 = proj.scale() * 1.32;
      const compassR2 = proj.scale() * 1.40;
      skyCtx.strokeStyle = 'oklch(55% 0.04 240 / 0.4)';
      skyCtx.lineWidth = 1.2;
      for (let i = 0; i < 24; i++) {
        const angle = (i * 15 + rot[0]) * Math.PI / 180;
        const major = i % 6 === 0;
        const r1 = compassR1, r2 = major ? compassR2 + 5 : compassR2;
        skyCtx.beginPath();
        skyCtx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
        skyCtx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
        skyCtx.stroke();
      }

      // Antipodal grid lines — the globe's far-side meridians, drawn faintly.
      // We draw the sky-projection sphere outline + graticule.
      skyCtx.strokeStyle = 'oklch(70% 0.03 240 / 0.18)';
      skyCtx.lineWidth = 0.5;
      const grat = d3.geoGraticule().step([15, 15])();
      skyCtx.beginPath();
      skyPath(grat);
      skyCtx.stroke();
    }

    // Use rAF to coalesce redraws — drag emits many events per frame.
    let rafId = null;
    function scheduleRedraw() {
      if (rafId != null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        redraw();
      });
    }

    function redraw() {
      drawSky();
      svg.selectAll('.sphere, .graticule-fg, .country, .borders').attr('d', path);
      updateColors();
      updatePin();
    }

    function updateColors() {
      svg.selectAll('.country').attr('fill', d => {
        const id = parseInt(d.id);
        if (state.phase === 'result' || state.phase === 'gameover') {
          if (state.target && id === state.target.id) {
            return state.isCorrect
              ? 'oklch(78% 0.16 145)'
              : 'oklch(72% 0.18 25)';
          }
          if (!state.isCorrect && id === state.clickedFeatureId && id != null) {
            return 'oklch(82% 0.1 25)';
          }
        }
        return 'oklch(88% 0.025 80)';
      });
    }

    function updatePin() {
      const pin = svg.select('.pin-group');
      if (state.clickedPoint) {
        const pos = proj([state.clickedPoint.lon, state.clickedPoint.lat]);
        if (pos) {
          pin.attr('display', 'block')
             .attr('transform', `translate(${pos[0]}, ${pos[1]})`);
        } else {
          pin.attr('display', 'none');
        }
      } else {
        pin.attr('display', 'none');
      }
    }

    // ── Drag rotation ────────────────────────────────────────────────
    let dragStart = null;
    let rotStart = proj.rotate();
    let lastPos = null;

    const drag = d3.drag()
      .on('start', (e) => {
        dragStart = d3.pointer(e, svg.node());
        rotStart = proj.rotate();
      })
      .on('drag', (e) => {
        const pos = d3.pointer(e, svg.node());
        const dx = pos[0] - dragStart[0];
        const dy = pos[1] - dragStart[1];
        // Sensitivity scales inversely with zoom — feels natural when zoomed in.
        const k = 0.3 * (baseRadius / proj.scale());
        proj.rotate([
          rotStart[0] + dx * k,
          Math.max(-88, Math.min(88, rotStart[1] - dy * k)),
          rotStart[2],
        ]);
        scheduleRedraw();
      });
    svg.call(drag);

    // ── Click vs drag detection ──────────────────────────────────────
    svg.on('mousedown', (e) => { lastPos = d3.pointer(e, svg.node()); });
    svg.on('click', (e) => {
      if (state.phase !== 'playing') return;
      const pos = d3.pointer(e, svg.node());
      const [x0, y0] = lastPos || pos;
      if (Math.hypot(pos[0] - x0, pos[1] - y0) > DRAG_THRESHOLD_PX) return;
      const coords = proj.invert(pos);
      if (!coords) return;
      let clickedId = null;
      for (const f of features.features) {
        if (d3.geoContains(f, coords)) { clickedId = parseInt(f.id); break; }
      }
      onClick(coords[1], coords[0], clickedId);
    });

    // ── Scroll-wheel zoom ────────────────────────────────────────────
    svg.on('wheel', (e) => {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.0015);
      const next = proj.scale() * factor;
      const min = baseRadius * MIN_SCALE_MULT;
      const max = baseRadius * MAX_SCALE_MULT;
      proj.scale(Math.max(min, Math.min(max, next)));
      scheduleRedraw();
    }, { passive: false });

    // Window resize support — keep aspect right.
    function handleResize() {
      const nw = container.clientWidth;
      const nh = container.clientHeight;
      if (nw === 0 || nh === 0) return;
      skyCanvas.width = nw; skyCanvas.height = nh;
      svg.attr('width', nw).attr('height', nh);
      proj.translate([nw / 2, nh / 2]);
      scheduleRedraw();
    }
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    redraw();

    // ── Public ───────────────────────────────────────────────────────
    return {
      setHighlight({ target, clickedFeatureId, isCorrect, phase }) {
        state.target = target;
        state.clickedFeatureId = clickedFeatureId;
        state.isCorrect = isCorrect;
        state.phase = phase;
        updateColors();
      },
      setPin(pin) {
        state.clickedPoint = pin;
        updatePin();
      },
      destroy() {
        ro.disconnect();
        if (rafId != null) cancelAnimationFrame(rafId);
        svg.remove();
        skyCanvas.remove();
      },
    };
  }

  global.GlobeRenderer = Object.freeze({ create });
})(window);
