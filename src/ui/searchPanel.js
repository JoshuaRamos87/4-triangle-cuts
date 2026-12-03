/**
 * Controller for View 3: Automated 4-Piece Search Engine.
 * Communicates with the ES-Module Web Worker, renders the multi-stage algebraic
 * pruning funnel, Dudeney rigidity curve, clickable result catalog, and JSON I/O.
 */

import { SKELETON_FAMILIES } from '../search/skeletonEnumerator.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== null) el.textContent = text;
  return el;
}

export class SearchPanelController {
  constructor(dom, callbacks = {}) {
    this.dom = dom;
    this.callbacks = callbacks;

    this.mode = 'combinatorial'; // 'combinatorial' | 'parametric'
    this.allowFlip = false;
    this.activeCatalogTab = 'verified';
    this.isRunning = false;
    this.hammeringItemId = null;
    this.latestSnapshot = null;

    this.worker = new Worker(new URL('../worker/searchWorker.js', import.meta.url), {
      type: 'module',
    });
    this.worker.onmessage = (e) => this._onWorkerMessage(e.data);
    this.worker.onerror = (err) => {
      this.dom.statusText.textContent = `Worker error: ${err.message}`;
      this._setRunning(false);
    };

    this._renderFamilyCheckboxes();
    this._bindEvents();
    this.pushConfig();
  }

  _renderFamilyCheckboxes() {
    const container = this.dom.familyCheckboxes;
    container.innerHTML = '';
    for (const fam of SKELETON_FAMILIES) {
      const label = document.createElement('label');
      label.className = 'family-check';
      const checked = true;
      label.innerHTML = `
        <input type="checkbox" value="${fam.id}" ${checked ? 'checked' : ''} />
        <span>
          <strong>${fam.name}</strong>
          <small>${fam.description}</small>
        </span>
      `;
      label.querySelector('input').addEventListener('change', () => this.pushConfig());
      container.appendChild(label);
    }
  }

  _getSelectedFamilies() {
    const boxes = this.dom.familyCheckboxes.querySelectorAll('input[type="checkbox"]:checked');
    const ids = Array.from(boxes).map((b) => b.value);
    return ids.length ? ids : ['H-TREE', 'CROSS-X'];
  }

  _buildConfig() {
    return {
      mode: this.mode,
      families: this._getSelectedFamilies(),
      allowCornerCuts: this.dom.checkCornerCuts ? this.dom.checkCornerCuts.checked : true,
      maxSubdivisions: Number(this.dom.selectSubdiv.value) || 0,
      allowFlip: this.allowFlip,
      maxSamples: Math.max(50, Math.min(1000, Number(this.dom.inputParamSamples.value) || 240)),
    };
  }

  setAllowFlip(allow) {
    this.allowFlip = !!allow;
    this.dom.ruleModeIndicator.textContent = this.allowFlip
      ? 'Rule: Reflections Allowed'
      : 'Rule: Rigid (No Flip)';
    this.pushConfig();
  }

  pushConfig() {
    this._setRunning(false);
    this.worker.postMessage({ type: 'CONFIGURE', config: this._buildConfig() });
  }

  _setRunning(flag) {
    this.isRunning = flag;
    this.dom.btnStart.disabled = flag;
    this.dom.btnPause.disabled = !flag;
    this.dom.btnStart.textContent = flag ? 'Searching…' : 'Start Search';
  }

  _applyModeUI(targetMode) {
    this.mode = targetMode === 'parametric' ? 'parametric' : 'combinatorial';
    const isComb = this.mode === 'combinatorial';
    this.dom.btnModeComb.classList.toggle('is-active', isComb);
    this.dom.btnModeParam.classList.toggle('is-active', !isComb);
    this.dom.combOptionsCard.classList.toggle('is-hidden', !isComb);
    this.dom.paramOptionsCard.classList.toggle('is-hidden', isComb);
    this.dom.combResultsWrap.classList.toggle('is-hidden', !isComb);
    this.dom.paramResultsWrap.classList.toggle('is-hidden', isComb);
  }

  _bindEvents() {
    this.dom.btnModeComb.addEventListener('click', () => {
      this._applyModeUI('combinatorial');
      this.pushConfig();
    });

    this.dom.btnModeParam.addEventListener('click', () => {
      this._applyModeUI('parametric');
      this.pushConfig();
    });

    if (this.dom.checkCornerCuts) {
      this.dom.checkCornerCuts.addEventListener('change', () => this.pushConfig());
    }
    this.dom.selectSubdiv.addEventListener('change', () => this.pushConfig());
    this.dom.inputParamSamples.addEventListener('change', () => this.pushConfig());

    this.dom.btnStart.addEventListener('click', () => {
      this._setRunning(true);
      this.dom.statusText.textContent = 'Running…';
      this.worker.postMessage({ type: 'START', config: this._buildConfig() });
    });

    this.dom.btnPause.addEventListener('click', () => {
      this._setRunning(false);
      this.worker.postMessage({ type: 'PAUSE' });
    });

    this.dom.btnStep.addEventListener('click', () => {
      this._setRunning(false);
      this.worker.postMessage({ type: 'STEP' });
    });

    this.dom.btnReset.addEventListener('click', () => {
      this._setRunning(false);
      this.worker.postMessage({ type: 'RESET' });
    });

    // Catalog filter tabs
    for (const tab of this.dom.catalogTabs) {
      tab.addEventListener('click', () => {
        this.activeCatalogTab = tab.dataset.cat;
        this.dom.catalogTabs.forEach((t) => t.classList.toggle('is-active', t === tab));
        if (this.latestSnapshot && this.latestSnapshot.mode === 'combinatorial') {
          this._renderCombinatorialCatalog(this.latestSnapshot);
        }
      });
    }

    // Export JSON
    this.dom.btnExport.addEventListener('click', () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        app: '4-triangle-cuts',
        searchSnapshot: this.latestSnapshot,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `4-triangle-cuts-${this.mode}-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    // Import JSON
    this.dom.inputImport.addEventListener('change', async (evt) => {
      const file = evt.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (parsed.searchSnapshot) {
          if (this.isRunning) {
            this._setRunning(false);
            this.worker.postMessage({ type: 'PAUSE', silent: true });
          }
          const snap = parsed.searchSnapshot;
          if (Array.isArray(snap.survivingTopologies)) {
            const seenIds = new Set();
            snap.survivingTopologies.forEach((item, idx) => {
              if (!item.id || seenIds.has(item.id)) {
                item.id = `${item.id || 'nm'}-imp${idx}`;
              }
              seenIds.add(item.id);
            });
          }
          this._applyModeUI(snap.mode);
          if (snap.config && typeof snap.config.allowFlip === 'boolean') {
            this.dom.ruleModeIndicator.textContent = snap.config.allowFlip
              ? 'Rule: Reflections Allowed (Imported)'
              : 'Rule: Rigid / No Flip (Imported)';
          }
          this.latestSnapshot = snap;
          this._renderSnapshot(snap);
          this.dom.statusText.textContent = 'Imported report (click items to inspect)';
        } else if (parsed.pieces && parsed.triangle && parsed.square) {
          if (this.callbacks.onInspectDissection) {
            this.callbacks.onInspectDissection(parsed);
          }
        }
      } catch (err) {
        this.dom.statusText.textContent = `Import failed: ${err.message}`;
      }
      evt.target.value = '';
    });
  }

  _onWorkerMessage(msg) {
    if (!msg || !msg.payload) return;

    if (msg.type === 'HAMMER_RESULT') {
      this._handleHammerResult(msg.payload);
      return;
    }

    this.latestSnapshot = msg.payload;

    if (msg.type === 'DONE') {
      this._setRunning(false);
      this.dom.statusText.textContent = 'Search Complete';
    } else if (msg.type === 'PAUSED') {
      this.dom.statusText.textContent = 'Paused';
    } else if (msg.type === 'RESET' || msg.type === 'CONFIGURED') {
      this.dom.statusText.textContent = 'Ready';
    } else if (msg.type === 'PROGRESS') {
      this.dom.statusText.textContent = this.isRunning ? 'Searching…' : 'Stepped';
    }

    this._renderSnapshot(msg.payload);
  }

  _handleHammerResult({ itemId, restarts, result }) {
    this.hammeringItemId = null;
    const snap = this.latestSnapshot;
    if (!snap || snap.mode !== 'combinatorial') return;

    const list = snap.survivingTopologies || [];
    const idx = list.findIndex((x) => x.id === itemId);
    if (idx === -1) {
      this._renderSnapshot(snap);
      return;
    }

    const item = list[idx];
    if (result.solved && result.dissection) {
      list.splice(idx, 1);
      snap.verifiedSolutions.push({
        id: item.id,
        classification: result.classification,
        residual: result.residual,
        gTFamily: item.gTFamily,
        gSFamily: item.gSFamily,
        usesFlip: item.usesFlip,
        coverageRatio: result.metrics?.coverageRatio ?? 1,
        overlapRatio: result.metrics?.overlapRatio ?? 0,
        dissection: result.dissection,
        equations: item.equations || [],
      });
      snap.stats.verifiedSolutions = snap.verifiedSolutions.length;
      if (result.classification === 'DUDENEY' || result.classification === 'DUDENEY_MIRROR') {
        snap.stats.dudeneyRediscovered = true;
      } else {
        snap.stats.novelCandidates = (snap.stats.novelCandidates || 0) + 1;
      }
      this.activeCatalogTab = 'verified';
      this.dom.catalogTabs.forEach((t) => t.classList.toggle('is-active', t.dataset.cat === 'verified'));
      this.dom.statusText.textContent = `★ Hammer ×${restarts} found a VERIFIED solution!`;
    } else {
      item.hammeredCount = (item.hammeredCount || 0) + restarts;
      item.deepRetried = true;
      if (Number.isFinite(result.residual) && result.residual < item.residual) {
        item.residual = result.residual;
        item.coverageRatio = result.metrics?.coverageRatio ?? item.coverageRatio;
        item.overlapRatio = result.metrics?.overlapRatio ?? item.overlapRatio;
        item.dissection = result.dissection ?? item.dissection;
      }
      list.sort((a, b) => a.residual - b.residual);
      snap.stats.bestNearMissResidual = list[0]?.residual ?? null;
      this.dom.statusText.textContent = `Hammer ×${restarts} complete: best residual ${item.residual.toFixed(4)} (${item.hammeredCount} extra tries)`;
    }

    this._renderSnapshot(snap);
  }

  _renderSnapshot(snap) {
    const pct = Math.round((snap.progress || 0) * 100);
    this.dom.progressPct.textContent = `${pct}%`;
    this.dom.progressFill.style.width = `${pct}%`;

    if (snap.mode === 'combinatorial') {
      this._renderCombinatorial(snap);
    } else {
      this._renderParametric(snap);
    }
  }

  _renderCombinatorial(snap) {
    const st = snap.stats;

    // Golden check badge
    if (st.dudeneyRediscovered) {
      this.dom.goldenBadge.textContent = 'Golden Check: Dudeney Rediscovered ✓';
      this.dom.goldenBadge.className = 'verdict-pill';
    } else if (st.done) {
      this.dom.goldenBadge.textContent = 'Golden Check: Enable H-Tree & Cross-X';
      this.dom.goldenBadge.className = 'verdict-pill is-warn';
    } else {
      this.dom.goldenBadge.textContent = 'Golden Check: Pending';
      this.dom.goldenBadge.className = 'verdict-pill is-neutral';
    }

    // Pruning Funnel
    const total = Math.max(1, st.totalGraphPairs);
    const afterL14 = Math.max(0, st.totalGraphPairs - st.prunedLemma14);
    const afterMulti = Math.max(0, st.pairsEvaluated - st.prunedLemma14 - st.prunedMultiset);
    const edPrunedTotal = st.prunedEDIrrational + st.prunedEDAlgebraic + st.prunedEDBounds;

    const rows = [
      {
        label: 'Enumerated (G_T, G_S) Pairs',
        sub: `${st.graphsTCount} T-graphs × ${st.graphsSCount} S-graphs`,
        value: st.pairsEvaluated,
        max: total,
        color: '#25527A',
      },
      {
        label: 'Stage 1 — Pruned by Lemma 14',
        sub: 'Piece contains ≥2 corners of T (a = 2 > √2·s)',
        value: st.prunedLemma14,
        max: total,
        color: '#8C6D1F',
      },
      {
        label: 'Stage 2 — Pruned by Piece Multiset',
        sub: 'Face vertex-count multisets incompatible',
        value: st.prunedMultiset,
        max: Math.max(1, afterL14),
        color: '#7B8390',
      },
      {
        label: 'Stage 3 — Pruned by 𝒱𝒟 & Lemma 18',
        sub: `${st.vdAssignmentsTested.toLocaleString()} corner matchings tested`,
        value: st.prunedVD,
        max: Math.max(1, st.vdAssignmentsTested),
        color: '#C58B1E',
      },
      {
        label: 'Stage 4 — Pruned by ℰ𝒟 Q(3^¼) Solver',
        sub: `${st.prunedEDIrrational} irrational · ${st.prunedEDAlgebraic} algebraic · ${st.prunedEDBounds} bounds`,
        value: edPrunedTotal,
        max: Math.max(1, st.edSystemsTested),
        color: '#C64A27',
      },
      {
        label: 'Stage 5 — 2D Realization Tested',
        sub: `${st.prunedRealization} non-Euclidean · ${st.deepRetriesTriggered || 0} deep retries · ${st.verifiedSolutions} verified`,
        value: st.realizationsTested,
        max: Math.max(1, st.edSystemsTested),
        color: '#266D5D',
      },
    ];

    const funnel = this.dom.pruningFunnel;
    funnel.innerHTML = '';
    for (const r of rows) {
      const pct = Math.min(100, Math.round((r.value / r.max) * 100));
      const div = document.createElement('div');
      div.className = 'funnel-row';
      div.innerHTML = `
        <div class="funnel-label">${r.label}<span class="funnel-sub">${r.sub}</span></div>
        <div class="funnel-bar-track"><div class="funnel-bar-fill" style="width:${pct}%;background:${r.color}"></div></div>
        <div class="funnel-count">${r.value.toLocaleString()}</div>
      `;
      funnel.appendChild(div);
    }

    // Counts & Catalog
    this.dom.countVerified.textContent = String(snap.verifiedSolutions.length);
    this.dom.countSurvivors.textContent = String(snap.survivingTopologies.length);
    this.dom.countPruned.textContent = String(snap.samplePruned.length);
    this._renderCombinatorialCatalog(snap);
  }

  _renderCombinatorialCatalog(snap) {
    const list = this.dom.catalogList;
    list.innerHTML = '';

    if (this.activeCatalogTab === 'verified') {
      if (snap.verifiedSolutions.length === 0) {
        list.innerHTML = `<div class="catalog-empty">No verified 2D solutions yet. Click <strong>Start Search</strong> to run the 5-stage matching-diagram pipeline.</div>`;
        return;
      }
      for (const sol of snap.verifiedSolutions) {
        const el = document.createElement('div');
        el.className = 'catalog-item is-clickable';
        const tag =
          sol.classification === 'NOVEL_CANDIDATE'
            ? '<span class="verdict-pill is-warn">NOVEL CANDIDATE</span>'
            : `<span class="verdict-pill">${sol.classification}</span>`;
        el.innerHTML = `
          <div>
            <div class="catalog-item-title">${sol.dissection.name}</div>
            <div class="catalog-item-meta mono">
              ${sol.gTFamily} → ${sol.gSFamily} · residual ${sol.residual.toExponential(2)} · fit ${(sol.coverageRatio * 100).toFixed(3)}% · ${sol.usesFlip ? 'Flipped' : 'Rigid'}
            </div>
          </div>
          <div>${tag}</div>
        `;
        el.addEventListener('click', () => {
          if (this.callbacks.onInspectDissection) {
            this.callbacks.onInspectDissection(sol.dissection);
          }
        });
        list.appendChild(el);
      }
      return;
    }

    if (this.activeCatalogTab === 'survivors') {
      if (snap.survivingTopologies.length === 0) {
        list.innerHTML = `<div class="catalog-empty">No algebraic survivors recorded yet.</div>`;
        return;
      }
      const sorted = snap.survivingTopologies.slice().sort((a, b) => a.residual - b.residual);
      for (const s of sorted) {
        const el = document.createElement('div');
        const hasDissection = !!s.dissection;
        el.className = `catalog-item${hasDissection ? ' is-clickable' : ''}`;
        const fitMeta =
          s.coverageRatio != null && s.overlapRatio != null
            ? ` · fit ${(s.coverageRatio * 100).toFixed(1)}% · overlap ${(s.overlapRatio * 100).toFixed(1)}%`
            : '';
        const flipMeta = typeof s.usesFlip === 'boolean' ? ` · ${s.usesFlip ? 'Flipped' : 'Rigid'}` : '';
        const hammerMeta = s.hammeredCount > 0 ? ` · hammered ×${s.hammeredCount}` : '';
        const pill = hasDissection
          ? s.deepRetried
            ? `<span class="verdict-pill ${s.residual < 0.55 ? 'is-warn' : 'is-neutral'}">Deep Retried · Inspect →</span>`
            : '<span class="verdict-pill is-neutral">Inspect →</span>'
          : '<span class="verdict-pill is-neutral">No 2D Closure</span>';

        const isThisHammering = this.hammeringItemId === s.id;
        const hammerBtnHtml = s.retryPayload
          ? `<button type="button" class="btn btn-secondary btn-sm btn-hammer"${this.hammeringItemId !== null ? ' disabled' : ''}>${isThisHammering ? 'Hammering…' : 'Hammer ×100'}</button>`
          : '';

        el.innerHTML = `
          <div>
            <div class="catalog-item-title">${s.gTFamily} → ${s.gSFamily} <span class="mono-meta">faces [${s.faceMultiset.join(',')}]</span></div>
            <div class="catalog-item-meta mono">
              Passed Lemma 14, 𝒱𝒟 Lemma 18 (${s.vdComponents} comps), ℰ𝒟 Q(3^¼) (${s.freeEdgeVars} free) · LM residual: ${s.residual.toFixed(4)}${fitMeta}${flipMeta}${hammerMeta}
            </div>
          </div>
          <div class="catalog-item-actions">
            ${hammerBtnHtml}
            ${pill}
          </div>
        `;
        if (s.retryPayload) {
          const hammerBtn = el.querySelector('.btn-hammer');
          hammerBtn.addEventListener('click', (evt) => {
            evt.stopPropagation();
            if (this.hammeringItemId !== null) return;
            if (this.isRunning) {
              this._setRunning(false);
              this.worker.postMessage({ type: 'PAUSE', silent: true });
            }
            this.hammeringItemId = s.id;
            this.dom.statusText.textContent = `Hammering ${s.gTFamily} → ${s.gSFamily} with 100 restarts…`;
            this._renderCombinatorialCatalog(snap);
            this.worker.postMessage({
              type: 'HAMMER_CANDIDATE',
              itemId: s.id,
              retryPayload: s.retryPayload,
              restarts: 100,
              maxIters: 120,
              rngSeed: (Date.now() + (s.hammeredCount || 0) * 997) >>> 0,
            });
          });
        }
        if (hasDissection) {
          el.addEventListener('click', () => {
            if (this.callbacks.onInspectDissection) {
              this.callbacks.onInspectDissection(s.dissection);
            }
          });
        }
        list.appendChild(el);
      }
      return;
    }

    // Pruned Proof Witnesses
    if (snap.samplePruned.length === 0) {
      list.innerHTML = `<div class="catalog-empty">No pruned witnesses collected yet.</div>`;
      return;
    }
    for (const p of snap.samplePruned) {
      const el = document.createElement('div');
      el.className = 'catalog-item';
      el.innerHTML = `
        <div>
          <div class="catalog-item-title">${p.gTFamily} × ${p.gSFamily} <span class="mono-meta">[${p.gTMultiset.join(',')}] vs [${p.gSMultiset.join(',')}]</span></div>
          <div class="catalog-item-meta">${p.reason}</div>
        </div>
        <span class="verdict-pill is-fail">${p.stage}</span>
      `;
      list.appendChild(el);
    }
  }

  _renderParametric(snap) {
    const st = snap.stats;
    this.dom.paramBestBadge.textContent =
      st.bestCoverage > 0
        ? `Best fit: ${(st.bestCoverage * 100).toFixed(2)}% (overlap ${(st.bestOverlap * 100).toFixed(2)}%)`
        : 'Best fit: —';
    this.dom.paramCountMeta.textContent = `${st.samplesTested} sampled · ${st.validFourPieceCuts} valid 4-piece cuts`;

    this._renderRigidityCurve(snap.rigidityCurve || []);

    const list = this.dom.paramCandidatesList;
    list.innerHTML = '';
    if (!snap.topCandidates || snap.topCandidates.length === 0) {
      list.innerHTML = `<div class="catalog-empty">Click <strong>Start Search</strong> to sweep Dudeney's rigidity neighborhood and sample continuous 3-cut families.</div>`;
      return;
    }
    for (const c of snap.topCandidates) {
      const el = document.createElement('div');
      el.className = 'catalog-item is-clickable';
      el.innerHTML = `
        <div>
          <div class="catalog-item-title">${c.family}</div>
          <div class="catalog-item-meta mono">
            Square fit: ${(c.coverageRatio * 100).toFixed(2)}% · Overlap: ${(c.overlapRatio * 100).toFixed(2)}%
          </div>
        </div>
        <span class="verdict-pill ${c.coverageRatio > 0.995 ? '' : 'is-neutral'}">Load →</span>
      `;
      el.addEventListener('click', () => {
        if (this.callbacks.onInspectDissection) {
          this.callbacks.onInspectDissection(c.dissection);
        }
      });
      list.appendChild(el);
    }
  }

  _renderRigidityCurve(points) {
    const svg = this.dom.svgRigidity;
    svg.innerHTML = '';

    const padL = 52, padR = 24, padT = 20, padB = 34;
    const W = 640, H = 200;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    // Axes
    svg.appendChild(svgEl('line', { x1: padL, y1: padT, x2: padL, y2: H - padB, stroke: '#C9BFAF', 'stroke-width': '1.2' }));
    svg.appendChild(svgEl('line', { x1: padL, y1: H - padB, x2: W - padR, y2: H - padB, stroke: '#C9BFAF', 'stroke-width': '1.2' }));

    // Horizontal reference lines (100%, 80%, 60%)
    for (const pct of [1.0, 0.8, 0.6]) {
      const y = padT + (1 - pct) * (plotH / 0.5);
      if (y >= padT && y <= H - padB) {
        svg.appendChild(svgEl('line', { x1: padL, y1: y, x2: W - padR, y2: y, stroke: '#EFEAE0', 'stroke-width': '1' }));
        svg.appendChild(svgEl('text', { x: padL - 8, y: y + 4, 'text-anchor': 'end', 'font-family': 'IBM Plex Mono', 'font-size': '10', fill: '#7B8390' }, `${Math.round(pct * 100)}%`));
      }
    }

    // Center line delta = 0 (Dudeney)
    const cx = padL + plotW / 2;
    svg.appendChild(svgEl('line', { x1: cx, y1: padT, x2: cx, y2: H - padB, stroke: '#C64A27', 'stroke-dasharray': '4 3', 'stroke-width': '1.2' }));
    svg.appendChild(svgEl('text', { x: cx, y: H - 10, 'text-anchor': 'middle', 'font-family': 'IBM Plex Mono', 'font-size': '10', fill: '#C64A27' }, 'δ = 0 (Dudeney)'));

    if (points.length === 0) {
      svg.appendChild(svgEl('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', 'font-family': 'Inter', 'font-size': '12', fill: '#7B8390' }, 'Run Parametric Explorer to plot square fit vs. cut perturbation δ'));
      return;
    }

    const toXY = (pt) => {
      const x = padL + ((pt.delta + 0.18) / 0.36) * plotW;
      const clampedCov = Math.max(0.5, Math.min(1.0, pt.coverage));
      const y = padT + (1.0 - clampedCov) * (plotH / 0.5);
      return { x, y };
    };

    const dPath = points
      .map((pt, i) => {
        const { x, y } = toXY(pt);
        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
    svg.appendChild(svgEl('path', { d: dPath, fill: 'none', stroke: '#25527A', 'stroke-width': '2.2' }));

    for (const pt of points) {
      const { x, y } = toXY(pt);
      const isZero = Math.abs(pt.delta) < 1e-4;
      svg.appendChild(svgEl('circle', {
        cx: x.toFixed(1),
        cy: y.toFixed(1),
        r: isZero ? '5' : '3',
        fill: isZero ? '#C64A27' : '#25527A',
      }));
    }
  }
}
