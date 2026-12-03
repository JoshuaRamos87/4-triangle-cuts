/**
 * Main application controller wiring together:
 *   - View 1: Dissection Workbench (WorkbenchCanvas)
 *   - View 2: Vertex & Edge Matching Diagrams (MatchingDiagramView)
 *   - View 3: Automated 4-Piece Search Engine (SearchPanelController)
 *   - Global rule toggle (No Flipping vs Allow Flipping)
 */

import { createDudeneyDissection } from '../math/dudeney.js';
import { polygonArea } from '../math/geometry.js';
import { evaluateSquarePlacement } from '../math/polygonOps.js';
import { VERTEX_TYPES } from '../math/cutGraph.js';
import { buildMatchingDiagramsFromDissection } from '../math/matchingDiagram.js';
import { WorkbenchCanvas } from './workbenchCanvas.js';
import { MatchingDiagramView } from './matchingDiagramView.js';
import { SearchPanelController } from './searchPanel.js';

class HaberdasherLabApp {
  constructor() {
    this.activeView = 'workbench';
    this.allowFlip = false;
    this.activeDissection = createDudeneyDissection({ mirrored: false });
    this.activeMD = null;

    this._cacheDom();
    this._initControllers();
    this._bindEvents();
    this.loadDissection(this.activeDissection, { switchToWorkbench: false });
  }

  _cacheDom() {
    this.dom = {
      // Navigation
      navTabs: Array.from(document.querySelectorAll('.nav-tab')),
      views: {
        workbench: document.getElementById('view-workbench'),
        diagrams: document.getElementById('view-diagrams'),
        search: document.getElementById('view-search'),
      },
      globalAllowFlip: document.getElementById('global-allow-flip'),
      btnLoadDudeney: document.getElementById('btn-load-dudeney'),

      // Workbench
      wbCanvas: document.getElementById('workbench-canvas'),
      wbModeDudeney: document.getElementById('wb-mode-dudeney'),
      wbModeSandbox: document.getElementById('wb-mode-sandbox'),
      wbActiveTitle: document.getElementById('wb-active-title'),
      wbShowVertices: document.getElementById('wb-show-vertices'),
      wbShowHinges: document.getElementById('wb-show-hinges'),
      canvasHint: document.getElementById('canvas-hint'),
      hingedBar: document.getElementById('hinged-controls-bar'),
      sandboxBar: document.getElementById('sandbox-controls-bar'),
      btnPlayMorph: document.getElementById('btn-play-morph'),
      morphSlider: document.getElementById('morph-slider'),
      morphPct: document.getElementById('morph-pct'),
      wbMirrorToggle: document.getElementById('wb-mirror-toggle'),

      toolCut: document.getElementById('tool-cut'),
      toolArrange: document.getElementById('tool-arrange'),
      btnUndoCut: document.getElementById('btn-undo-cut'),
      btnClearCuts: document.getElementById('btn-clear-cuts'),
      btnSeedDudeney: document.getElementById('btn-seed-dudeney-cuts'),
      btnFlipPiece: document.getElementById('btn-flip-piece'),
      btnOptimizeFit: document.getElementById('btn-optimize-fit'),

      metricPieces: document.getElementById('metric-pieces'),
      metricCoverage: document.getElementById('metric-coverage'),
      metricOverlap: document.getElementById('metric-overlap'),
      vertexTypeTable: document.getElementById('vertex-type-table'),
      pieceInventory: document.getElementById('piece-inventory'),
      btnJumpDiagrams: document.getElementById('btn-jump-diagrams'),

      // Matching Diagrams
      diagramDom: {
        statusBadges: document.getElementById('diagram-status-badges'),
        gtSummary: document.getElementById('gt-summary'),
        gsSummary: document.getElementById('gs-summary'),
        svgGT: document.getElementById('svg-gt-mini'),
        svgGS: document.getElementById('svg-gs-mini'),
        legend: document.getElementById('diagram-legend'),
        hoverReadout: document.getElementById('hover-readout'),
        vdPill: document.getElementById('vd-lemma18-pill'),
        edPill: document.getElementById('ed-solver-pill'),
        svgVD: document.getElementById('svg-vd'),
        svgED: document.getElementById('svg-ed'),
        edDofMeta: document.getElementById('ed-dof-meta'),
        equationsList: document.getElementById('equations-list'),
      },

      // Search Panel
      searchDom: {
        btnModeComb: document.getElementById('search-mode-comb'),
        btnModeParam: document.getElementById('search-mode-param'),
        combOptionsCard: document.getElementById('comb-options-card'),
        paramOptionsCard: document.getElementById('param-options-card'),
        combResultsWrap: document.getElementById('comb-results-wrap'),
        paramResultsWrap: document.getElementById('param-results-wrap'),
        familyCheckboxes: document.getElementById('family-checkboxes'),
        checkCornerCuts: document.getElementById('check-corner-cuts'),
        selectSubdiv: document.getElementById('select-subdiv'),
        inputParamSamples: document.getElementById('input-param-samples'),
        btnStart: document.getElementById('btn-search-start'),
        btnPause: document.getElementById('btn-search-pause'),
        btnStep: document.getElementById('btn-search-step'),
        btnReset: document.getElementById('btn-search-reset'),
        statusText: document.getElementById('search-status-text'),
        progressPct: document.getElementById('search-progress-pct'),
        progressFill: document.getElementById('search-progress-fill'),
        btnExport: document.getElementById('btn-export-json'),
        inputImport: document.getElementById('input-import-json'),
        goldenBadge: document.getElementById('golden-check-badge'),
        pruningFunnel: document.getElementById('pruning-funnel'),
        catalogTabs: Array.from(document.querySelectorAll('.cat-tab')),
        countVerified: document.getElementById('count-verified'),
        countSurvivors: document.getElementById('count-survivors'),
        countPruned: document.getElementById('count-pruned'),
        ruleModeIndicator: document.getElementById('rule-mode-indicator'),
        catalogList: document.getElementById('catalog-list'),
        paramBestBadge: document.getElementById('param-best-badge'),
        paramCountMeta: document.getElementById('param-count-meta'),
        svgRigidity: document.getElementById('svg-rigidity'),
        paramCandidatesList: document.getElementById('param-candidates-list'),
      },
    };
  }

  _initControllers() {
    this.workbench = new WorkbenchCanvas(this.dom.wbCanvas, {
      onDissectionChange: (customDissection) => {
        this.activeDissection = customDissection;
        this._refreshAnalytics();
      },
      onSelectionChange: (idx) => {
        this._updateFlipButtonState(idx);
        this._renderPieceInventory();
      },
    });

    this.diagramsView = new MatchingDiagramView(this.dom.diagramDom);

    this.searchPanel = new SearchPanelController(this.dom.searchDom, {
      onInspectDissection: (dissection) => {
        this.loadDissection(dissection, { switchToWorkbench: true });
      },
    });
  }

  _bindEvents() {
    // View navigation tabs
    for (const tab of this.dom.navTabs) {
      tab.addEventListener('click', () => this.switchView(tab.dataset.view));
    }

    // Global Allow Flipping toggle
    this.dom.globalAllowFlip.addEventListener('change', () => {
      this.allowFlip = this.dom.globalAllowFlip.checked;
      this.workbench.setAllowFlip(this.allowFlip);
      this.searchPanel.setAllowFlip(this.allowFlip);
      this._updateFlipButtonState(this.workbench.selectedPieceIdx);
    });

    // Reset Dudeney
    this.dom.btnLoadDudeney.addEventListener('click', () => {
      const mirrored = this.dom.wbMirrorToggle.checked;
      this.dom.wbModeDudeney.click();
      this.loadDissection(createDudeneyDissection({ mirrored }), { switchToWorkbench: true });
    });

    // Workbench mode switch
    this.dom.wbModeDudeney.addEventListener('click', () => {
      this.dom.wbModeDudeney.classList.add('is-active');
      this.dom.wbModeSandbox.classList.remove('is-active');
      this.dom.hingedBar.classList.remove('is-hidden');
      this.dom.sandboxBar.classList.add('is-hidden');
      this.dom.canvasHint.textContent =
        'Scrub the hinged morph slider below or inspect cut-graph vertex types T1–T6.';
      this.workbench.setMode('dudeney');
      if (this.activeDissection.id === 'custom-sandbox') {
        this.loadDissection(createDudeneyDissection({ mirrored: this.dom.wbMirrorToggle.checked }));
      }
    });

    this.dom.wbModeSandbox.addEventListener('click', () => {
      this.dom.wbModeSandbox.classList.add('is-active');
      this.dom.wbModeDudeney.classList.remove('is-active');
      this.dom.hingedBar.classList.add('is-hidden');
      this.dom.sandboxBar.classList.remove('is-hidden');
      this.dom.canvasHint.textContent =
        'Left: click-drag across Triangle T to draw straight cuts (snaps to sides/midpoints). Right: drag pieces onto Square S, drag the red handle or scroll wheel to rotate (Shift snaps 15°).';
      this.workbench.setMode('sandbox');
    });

    // Workbench overlays
    this.dom.wbShowVertices.addEventListener('change', () => {
      this.workbench.setShowVertices(this.dom.wbShowVertices.checked);
    });
    this.dom.wbShowHinges.addEventListener('change', () => {
      this.workbench.setShowHinges(this.dom.wbShowHinges.checked);
    });

    // Hinged morph slider & animation
    this.dom.morphSlider.addEventListener('input', () => {
      this.workbench.stopMorphAnimation();
      this.dom.btnPlayMorph.textContent = 'Play Morph';
      const t = Number(this.dom.morphSlider.value) / 1000;
      this.dom.morphPct.textContent = `${Math.round(t * 100)}%`;
      this.workbench.setMorphT(t);
    });

    this.dom.btnPlayMorph.addEventListener('click', () => {
      const playing = this.workbench.togglePlayMorph((t, stillPlaying) => {
        this.dom.morphSlider.value = String(Math.round(t * 1000));
        this.dom.morphPct.textContent = `${Math.round(t * 100)}%`;
        if (!stillPlaying) this.dom.btnPlayMorph.textContent = 'Play Morph';
      });
      this.dom.btnPlayMorph.textContent = playing ? 'Pause' : 'Play Morph';
    });

    this.dom.wbMirrorToggle.addEventListener('change', () => {
      const mirrored = this.dom.wbMirrorToggle.checked;
      this.loadDissection(createDudeneyDissection({ mirrored }), { switchToWorkbench: false });
    });

    // Sandbox tools
    this.dom.toolCut.addEventListener('click', () => {
      this.dom.toolCut.classList.add('is-active');
      this.dom.toolArrange.classList.remove('is-active');
      this.workbench.setSandboxTool('cut');
    });
    this.dom.toolArrange.addEventListener('click', () => {
      this.dom.toolArrange.classList.add('is-active');
      this.dom.toolCut.classList.remove('is-active');
      this.workbench.setSandboxTool('arrange');
    });

    this.dom.btnUndoCut.addEventListener('click', () => this.workbench.undoCut());
    this.dom.btnClearCuts.addEventListener('click', () => this.workbench.clearCuts());
    this.dom.btnSeedDudeney.addEventListener('click', () => this.workbench.seedDudeneyCuts());
    this.dom.btnFlipPiece.addEventListener('click', () => this.workbench.flipSelectedPiece());
    this.dom.btnOptimizeFit.addEventListener('click', () => this.workbench.optimizeSandboxFit());

    this.dom.btnJumpDiagrams.addEventListener('click', () => this.switchView('diagrams'));
  }

  switchView(viewName) {
    this.activeView = viewName;
    for (const tab of this.dom.navTabs) {
      const active = tab.dataset.view === viewName;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    }
    for (const [key, el] of Object.entries(this.dom.views)) {
      el.classList.toggle('is-active', key === viewName);
    }
    if (viewName === 'diagrams' && this.activeMD) {
      this.diagramsView.render(this.activeDissection, this.activeMD);
    }
    if (viewName === 'workbench') {
      this.workbench.render();
    }
  }

  loadDissection(dissection, { switchToWorkbench = false } = {}) {
    this.activeDissection = dissection;
    this.dom.wbActiveTitle.textContent = dissection.name;

    // Show/hide hinged bar depending on whether dissection is hinged
    if (this.workbench.mode === 'dudeney') {
      this.dom.hingedBar.classList.toggle('is-hidden', !dissection.isHinged);
      if (dissection.isHinged) {
        this.dom.morphSlider.value = '1000';
        this.dom.morphPct.textContent = '100%';
        this.workbench.setMorphT(1);
      }
    }

    this._refreshAnalytics();
    this.workbench.setDissection(dissection, this.activeMD?.gT, this.activeMD?.gS);

    if (switchToWorkbench) {
      this.switchView('workbench');
    }
  }

  _refreshAnalytics() {
    const d = this.activeDissection;
    this.dom.wbActiveTitle.textContent = d.name;

    // Coverage & overlap metrics
    const metrics = evaluateSquarePlacement(
      d.pieces.map((p) => p.squarePoly),
      d.square
    );
    this.dom.metricPieces.textContent = String(d.pieces.length);
    this.dom.metricCoverage.textContent = `${(metrics.coverageRatio * 100).toFixed(2)}%`;
    this.dom.metricOverlap.textContent = `${(metrics.overlapRatio * 100).toFixed(2)}%`;

    // Build Matching Diagrams (VD & ED)
    if (d.pieces.length > 0) {
      this.activeMD = buildMatchingDiagramsFromDissection(d);
      this.workbench.setCutGraphs(this.activeMD.gT, this.activeMD.gS);
      this._renderVertexTypeTable(this.activeMD.gT, this.activeMD.gS);
      if (this.activeView === 'diagrams') {
        this.diagramsView.render(d, this.activeMD);
      }
    }

    this._renderPieceInventory();
  }

  _renderVertexTypeTable(gT, gS) {
    const container = this.dom.vertexTypeTable;
    container.innerHTML = `
      <div class="vtype-row is-header">
        <span></span><span>Vertex Type</span><span class="mono">G_T</span><span class="mono">G_S</span>
      </div>
    `;
    for (const info of Object.values(VERTEX_TYPES)) {
      const cT = gT.typeCounts[info.key] || 0;
      const cS = gS.typeCounts[info.key] || 0;
      const row = document.createElement('div');
      row.className = 'vtype-row';
      row.innerHTML = `
        <span class="vtype-dot" style="background:${info.color}"></span>
        <span>${info.label}</span>
        <span class="mono">${cT}</span>
        <span class="mono">${cS}</span>
      `;
      container.appendChild(row);
    }
  }

  _renderPieceInventory() {
    const container = this.dom.pieceInventory;
    container.innerHTML = '';
    const pieces = this.activeDissection.pieces;

    pieces.forEach((p, idx) => {
      const area = polygonArea(p.trianglePoly);
      const el = document.createElement('div');
      el.className = `piece-item ${idx === this.workbench.selectedPieceIdx ? 'is-selected' : ''}`;
      el.innerHTML = `
        <div class="piece-name-wrap">
          <span class="piece-swatch" style="background:${p.color}"></span>
          <span>P${idx + 1} · ${p.trianglePoly.length}-gon${p.transform?.flipped ? ' (flipped)' : ''}</span>
        </div>
        <span class="mono-meta">A=${area.toFixed(3)}</span>
      `;
      el.addEventListener('click', () => {
        this.workbench.selectPiece(idx === this.workbench.selectedPieceIdx ? -1 : idx);
      });
      container.appendChild(el);
    });
  }

  _updateFlipButtonState(selectedIdx) {
    this.dom.btnFlipPiece.disabled = !this.allowFlip || selectedIdx < 0;
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__haberdasherApp = new HaberdasherLabApp();
});
