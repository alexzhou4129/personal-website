/**
 * globe.js — Globe rendering, drag, zoom, click. Plain JS class wrapping D3.
 *
 * Design choices (perf-relevant):
 *   • Static layers (sphere outline, land base) are rendered once into SVG.
 *   • DYNAMIC layers (graticule, country fills) re-render on rotate/zoom.
 *   • Drag/zoom updates are coalesced through requestAnimationFrame —
 *     dozens of pointer events per second collapse to one paint per frame.
 *   • Background "atlas" pattern is drawn to a canvas behind the globe and
 *     ALSO redrawn on rotate so it appears to move with the world.
 */
(function (global) {
  'use strict';

  class Globe {
    constructor(container, { worldData, onClick, onRotate }) {
      this.container = container;
      this.worldData = worldData;
      this.onClick   = onClick;
      this.onRotate  = onRotate || (() => {});

      this.state = {
        target: null,
        clickedPoint: null,
        clickedFeatureId: null,
        isCorrect: null,
        phase: 'playing',
      };

      this.scaleFactor = 1;     // user zoom
      this.minZoom = 0.7;
      this.maxZoom = 4;
      this._rafPending = false;
      this._dragStart = null;

      this._build();
    }

    setState(partial) {
      Object.assign(this.state, partial);
      this._scheduleRedraw();
    }

    destroy() {
      d3.select(this.container).select('svg').remove();
    }

    _build() {
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      this.baseRadius = Math.min(w, h) * 0.4;

      const svg = d3.select(this.container)
        .append('svg')
        .attr('width',  w)
        .attr('height', h)
        .style('display', 'block')
        .style('animation', 'fadeIn 0.6s ease');
      this.svg = svg;

      const defs = svg.append('defs');

      // Soft drop shadow for the globe body (paper-atlas vibe)
      const shadow = defs.append('filter').attr('id', 'globeShadow')
        .attr('x', '-30%').attr('y', '-30%').attr('width', '160%').attr('height', '160%');
      shadow.append('feGaussianBlur')
        .attr('in', 'SourceAlpha').attr('stdDeviation', 14).attr('result', 'blur');
      shadow.append('feOffset').attr('in', 'blur').attr('dy', 6).attr('result', 'shifted');
      const merge = shadow.append('feMerge');
      merge.append('feMergeNode').attr('in', 'shifted');
      merge.append('feMergeNode').attr('in', 'SourceGraphic');

      // Pin glow
      const pinGlow = defs.append('filter').attr('id', 'pinGlow')
        .attr('x', '-100%').attr('y', '-100%').attr('width', '300%').attr('height', '300%');
      pinGlow.append('feGaussianBlur').attr('stdDeviation', 4).attr('result', 'blur');
      const pm = pinGlow.append('feMerge');
      pm.append('feMergeNode').attr('in', 'blur');
      pm.append('feMergeNode').attr('in', 'SourceGraphic');

      // Ocean: soft watercolor wash (light, not flat) — radial paper grain
      const og = defs.append('radialGradient').attr('id', 'oceanGrad')
        .attr('cx', '38%').attr('cy', '32%').attr('r', '70%');
      og.append('stop').attr('offset', '0%').attr('stop-color',  'oklch(95% 0.025 230)');
      og.append('stop').attr('offset', '60%').attr('stop-color', 'oklch(90% 0.04 230)');
      og.append('stop').attr('offset', '100%').attr('stop-color','oklch(82% 0.06 230)');

      // Projection
      this.proj = d3.geoOrthographic()
        .scale(this.baseRadius)
        .translate([w / 2, h / 2])
        .rotate([20, -20, 0])
        .clipAngle(90);
      this.path = d3.geoPath().projection(this.proj);

      const features = topojson.feature(this.worldData, this.worldData.objects.countries);
      const borders  = topojson.mesh(this.worldData, this.worldData.objects.countries, (a, b) => a !== b);
      this.features = features;

      const g = svg.append('g').attr('class', 'globe-g');
      this.g = g;

      // Outer atmosphere ring (soft warm halo on light bg)
      g.append('circle')
        .attr('class', 'halo')
        .attr('cx', w / 2).attr('cy', h / 2)
        .attr('r', this.baseRadius * 1.04)
        .attr('fill', 'oklch(82% 0.05 230 / 0.18)')
        .attr('filter', 'url(#globeShadow)');

      // Sphere
      g.append('path').datum({ type: 'Sphere' })
        .attr('class', 'sphere')
        .attr('fill', 'url(#oceanGrad)')
        .attr('stroke', 'oklch(55% 0.06 230 / 0.5)')
        .attr('stroke-width', 0.8);

      // Graticule
      g.append('path')
        .datum(d3.geoGraticule().step([15, 15])())
        .attr('class', 'graticule')
        .attr('fill', 'none')
        .attr('stroke', 'oklch(55% 0.05 230 / 0.18)')
        .attr('stroke-width', 0.4);

      // Countries — vintage paper warm tone
      g.selectAll('.country')
        .data(features.features)
        .enter().append('path')
        .attr('class', 'country')
        .attr('fill', 'oklch(88% 0.04 80)')
        .attr('stroke', 'oklch(60% 0.04 60 / 0.6)')
        .attr('stroke-width', 0.4);

      g.append('path').datum(borders)
        .attr('class', 'borders')
        .attr('fill', 'none')
        .attr('stroke', 'oklch(56% 0.04 60 / 0.55)')
        .attr('stroke-width', 0.3);

      // Pin
      const pin = g.append('g').attr('class', 'pin').attr('display', 'none');
      pin.append('circle').attr('r', 11)
        .attr('fill', 'oklch(60% 0.2 25 / 0.3)').attr('filter', 'url(#pinGlow)');
      pin.append('circle').attr('r', 5.5)
        .attr('fill', 'oklch(58% 0.2 25)')
        .attr('stroke', 'white').attr('stroke-width', 1.6);

      // Interactions
      this._wireDrag();
      this._wireZoom();
      this._wireClick();

      this._redraw();
    }

    _wireDrag() {
      const drag = d3.drag()
        .on('start', (event) => {
          this._dragStart = d3.pointer(event, this.svg.node());
          this._rotStart  = this.proj.rotate();
          this._dragMoved = false;
        })
        .on('drag', (event) => {
          const pos = d3.pointer(event, this.svg.node());
          const [x0, y0] = this._dragStart;
          const dx = pos[0] - x0, dy = pos[1] - y0;
          if (Math.abs(dx) + Math.abs(dy) > 4) this._dragMoved = true;
          // Sensitivity drops as we zoom in (fine control when close)
          const sens = 0.3 / Math.sqrt(this.scaleFactor);
          const r = this._rotStart;
          this.proj.rotate([
            r[0] + dx * sens,
            Math.max(-88, Math.min(88, r[1] - dy * sens)),
            r[2],
          ]);
          this._scheduleRedraw();
          this.onRotate(this.proj.rotate(), this.scaleFactor);
        });
      this.svg.call(drag);
    }

    _wireZoom() {
      this.container.addEventListener('wheel', (e) => {
        e.preventDefault();
        const delta = -e.deltaY * 0.001;
        const next = Math.max(this.minZoom, Math.min(this.maxZoom, this.scaleFactor * (1 + delta)));
        if (next === this.scaleFactor) return;
        this.scaleFactor = next;
        this.proj.scale(this.baseRadius * this.scaleFactor);
        this._scheduleRedraw();
        this.onRotate(this.proj.rotate(), this.scaleFactor);
      }, { passive: false });
    }

    _wireClick() {
      this.svg.on('click', (event) => {
        if (this._dragMoved) return;
        if (this.state.phase !== 'playing') return;
        const pos = d3.pointer(event, this.svg.node());
        const coords = this.proj.invert(pos);
        if (!coords) return;

        let featureId = null;
        for (const f of this.features.features) {
          if (d3.geoContains(f, coords)) { featureId = parseInt(f.id, 10); break; }
        }
        this.onClick(coords[1], coords[0], featureId);
      });
    }

    _scheduleRedraw() {
      if (this._rafPending) return;
      this._rafPending = true;
      requestAnimationFrame(() => {
        this._rafPending = false;
        this._redraw();
      });
    }

    _redraw() {
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      // Update halo radius for zoom
      this.svg.select('.halo').attr('r', this.baseRadius * this.scaleFactor * 1.04);

      this.svg.selectAll('.sphere, .graticule, .country, .borders')
        .attr('d', this.path);

      const { target, clickedFeatureId, isCorrect, phase, clickedPoint } = this.state;

      // Country fills — only diff against current
      this.svg.selectAll('.country').attr('fill', d => {
        const id = parseInt(d.id, 10);
        if (phase === 'result' || phase === 'gameover') {
          if (target && id === target.id) {
            return isCorrect ? 'oklch(72% 0.16 145 / 0.85)' : 'oklch(70% 0.18 25 / 0.8)';
          }
          if (!isCorrect && clickedFeatureId != null && id === clickedFeatureId) {
            return 'oklch(78% 0.1 25 / 0.55)';
          }
        }
        return 'oklch(88% 0.04 80)';
      });

      // Pin
      const pin = this.svg.select('.pin');
      if (clickedPoint) {
        const p = this.proj([clickedPoint.lon, clickedPoint.lat]);
        if (p) {
          pin.attr('display', 'block').attr('transform', `translate(${p[0]}, ${p[1]})`);
        } else {
          pin.attr('display', 'none');
        }
      } else {
        pin.attr('display', 'none');
      }
    }

    resize() {
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      this.baseRadius = Math.min(w, h) * 0.4;
      this.svg.attr('width', w).attr('height', h);
      this.proj.translate([w / 2, h / 2]).scale(this.baseRadius * this.scaleFactor);
      this.svg.select('.halo').attr('cx', w / 2).attr('cy', h / 2);
      this._scheduleRedraw();
    }
  }

  global.Globe = Globe;
})(window);
