/**
 * Interactive SVG visualizer for Demaine–Kamata–Uehara Vertex Matching Diagrams (VD)
 * and Edge Matching Diagrams (ED), with synchronized G_T / G_S mini cut-graph sketches
 * and bidirectional hover cross-highlighting.
 */

import { SQRT3, SQ_SIDE } from '../math/geometry.js';
import { VERTEX_TYPES } from '../math/cutGraph.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  if (text !== null) el.textContent = text;
  return el;
}

export class MatchingDiagramView {
  constructor(dom) {
    this.dom = dom;
    this.data = null;
    this._renderLegend();
  }

  _renderLegend() {
    const container = this.dom.legend;
    container.innerHTML = '';
    for (const info of Object.values(VERTEX_TYPES)) {
      const item = document.createElement('div');
      item.className = 'legend-item';
      item.innerHTML = `<span class="vtype-dot" style="background:${info.color}"></span><span><strong>${info.short}</strong> ${info.label.replace(/^Type \d+: /, '')}</span>`;
      container.appendChild(item);
    }
  }

  render(dissection, mdData) {
    this.dissection = dissection;
    this.data = mdData;

    const { gT, gS, vd, ed } = mdData;

    // Header summary badges
    this.dom.gtSummary.textContent = `${gT.vertices.length}V · ${gT.edges.length}E`;
    this.dom.gsSummary.textContent = `${gS.vertices.length}V · ${gS.edges.length}E`;

    this.dom.vdPill.textContent = vd.allLemma18Pass && vd.allBalanced
      ? `Lemma 18: Pass (${vd.components.length} components)`
      : 'Lemma 18 / Angle Balance: Violated';
    this.dom.vdPill.className = `verdict-pill ${vd.allLemma18Pass && vd.allBalanced ? '' : 'is-fail'}`;

    this.dom.edPill.textContent = ed.linearSolution.consistent
      ? `Q(3^¼) System: Consistent`
      : `Q(3^¼) System: ${ed.linearSolution.contradictionType}`;
    this.dom.edPill.className = `verdict-pill ${ed.linearSolution.consistent ? '' : 'is-fail'}`;

    this.dom.statusBadges.innerHTML = `
      <span class="verdict-pill is-neutral">${dissection.name}</span>
      <span class="verdict-pill ${vd.allLemma18Pass ? '' : 'is-fail'}">𝒱𝒟 Components: ${vd.components.length}</span>
      <span class="verdict-pill ${ed.linearSolution.consistent ? '' : 'is-fail'}">ℰ𝒟 Chains: ${ed.chains.length}</span>
    `;

    // Mini cut graphs
    this._renderMiniCutGraph(this.dom.svgGT, gT, dissection.pieces.map((p) => ({ id: p.id, color: p.color, poly: p.trianglePoly })), 'T');
    this._renderMiniCutGraph(this.dom.svgGS, gS, dissection.pieces.map((p) => ({ id: p.id, color: p.color, poly: p.squarePoly })), 'S');

    // Main bipartite diagrams
    this._renderVD(vd);
    this._renderED(ed);

    // RREF Equations
    this._renderEquations(ed);
  }

  _renderMiniCutGraph(svg, g, pieces, kind) {
    svg.innerHTML = '';
    const mapPt = kind === 'T'
      ? (p) => ({ x: 160 + (p.x - 1.0) * 115, y: 145 - (p.y - SQRT3 / 3) * 115 })
      : (p) => ({ x: 160 + (p.x - SQ_SIDE / 2) * 125, y: 118 - (p.y - SQ_SIDE / 2) * 125 });

    // Pieces fill
    for (const pc of pieces) {
      const ptsStr = pc.poly.map((p) => {
        const q = mapPt(p);
        return `${q.x.toFixed(1)},${q.y.toFixed(1)}`;
      }).join(' ');
      svg.appendChild(svgEl('polygon', {
        points: ptsStr,
        fill: pc.color,
        'fill-opacity': '0.20',
        stroke: 'none',
      }));
    }

    // Atomic edges
    for (const e of g.edges) {
      const a = mapPt(g.vertices[e.u]);
      const b = mapPt(g.vertices[e.v]);
      const line = svgEl('line', {
        x1: a.x.toFixed(1),
        y1: a.y.toFixed(1),
        x2: b.x.toFixed(1),
        y2: b.y.toFixed(1),
        stroke: e.isBoundary ? '#181C22' : '#4E5663',
        'stroke-width': e.isBoundary ? '2.2' : '1.6',
        'data-edge-id': `${kind === 'T' ? 'ET' : 'ES'}:${e.id}`,
        class: 'mini-edge',
      });
      svg.appendChild(line);
    }

    // Vertices
    for (const v of g.vertices) {
      const p = mapPt(v);
      const info = VERTEX_TYPES[v.type] || VERTEX_TYPES.SIDE;
      const group = svgEl('g', {
        'data-vertex-id': `${kind}:${v.id}`,
        class: 'mini-vertex',
      });
      group.appendChild(svgEl('circle', {
        cx: p.x.toFixed(1),
        cy: p.y.toFixed(1),
        r: '5.5',
        fill: info.color,
        stroke: '#FFFFFF',
        'stroke-width': '1.6',
      }));
      group.appendChild(svgEl('text', {
        x: (p.x + 8).toFixed(1),
        y: (p.y + 3).toFixed(1),
        fill: '#181C22',
        'font-family': 'IBM Plex Mono, monospace',
        'font-size': '10',
        'font-weight': '600',
      }, v.label));
      svg.appendChild(group);
    }
  }

  _renderVD(vd) {
    const svg = this.dom.svgVD;
    svg.innerHTML = '';

    // Order nodes by component so connected components sit neatly grouped with minimal crossings!
    const nodesT = vd.nodesT.slice().sort((a, b) => a.componentId - b.componentId || a.rawId - b.rawId);
    const nodesS = vd.nodesS.slice().sort((a, b) => a.componentId - b.componentId || a.rawId - b.rawId);

    const maxRows = Math.max(nodesT.length, nodesS.length, 4);
    const rowH = 38;
    const padTop = 44;
    const height = Math.max(320, padTop + maxRows * rowH + 30);
    svg.setAttribute('viewBox', `0 0 560 ${height}`);

    // Column headings
    svg.appendChild(svgEl('text', { x: 105, y: 24, 'text-anchor': 'middle', 'font-family': 'IBM Plex Mono', 'font-size': '11', 'font-weight': '600', fill: '#5A6270' }, 'Vertices of G_T'));
    svg.appendChild(svgEl('text', { x: 455, y: 24, 'text-anchor': 'middle', 'font-family': 'IBM Plex Mono', 'font-size': '11', 'font-weight': '600', fill: '#5A6270' }, 'Vertices of G_S'));

    const pos = new Map();
    nodesT.forEach((n, i) => pos.set(n.id, { x: 115, y: padTop + i * rowH + 14 }));
    nodesS.forEach((n, i) => pos.set(n.id, { x: 445, y: padTop + i * rowH + 14 }));

    // Draw links (piece corners) with subtle curve offset for parallel links
    const pairCount = new Map();
    for (const link of vd.links) {
      const pT = pos.get(link.tNodeId);
      const pS = pos.get(link.sNodeId);
      if (!pT || !pS) continue;
      const pk = `${link.tNodeId}|${link.sNodeId}`;
      const idx = pairCount.get(pk) || 0;
      pairCount.set(pk, idx + 1);
      const bend = (idx - 0.5 * (idx > 0 ? 1 : 0)) * 18;
      const midX = (pT.x + pS.x) / 2;
      const midY = (pT.y + pS.y) / 2 + bend;

      const path = svgEl('path', {
        d: `M ${pT.x + 28} ${pT.y} Q ${midX} ${midY} ${pS.x - 28} ${pS.y}`,
        fill: 'none',
        stroke: link.color,
        'stroke-width': '2.4',
        'stroke-opacity': '0.82',
        style: 'cursor: pointer; transition: opacity 120ms ease;',
      });

      const comp = vd.components[link.componentId];
      const deg = ((link.angle * 180) / Math.PI).toFixed(1);
      path.addEventListener('mouseenter', () => {
        this._highlightVertices([link.tNodeId, link.sNodeId]);
        this.dom.hoverReadout.textContent =
          `Piece P${link.pieceId + 1} corner (${deg}°): ${link.tNodeId} ↔ ${link.sNodeId} | Component #${link.componentId + 1} (${comp?.summary || ''}, Lemma 18: ${comp?.lemma18Pass ? 'Pass' : 'Fail'})`;
      });
      path.addEventListener('mouseleave', () => this._clearHighlights());
      svg.appendChild(path);
    }

    // Draw nodes
    const drawNode = (n) => {
      const p = pos.get(n.id);
      const info = VERTEX_TYPES[n.type] || VERTEX_TYPES.SIDE;
      const wDeg = Math.round((n.weight * 180) / Math.PI);
      const g = svgEl('g', { style: 'cursor: pointer;' });
      g.appendChild(svgEl('rect', {
        x: p.x - 56,
        y: p.y - 13,
        width: 112,
        height: 26,
        rx: 5,
        fill: '#FFFFFF',
        stroke: info.color,
        'stroke-width': '1.6',
      }));
      g.appendChild(svgEl('circle', {
        cx: p.x - 42,
        cy: p.y,
        r: 4.5,
        fill: info.color,
      }));
      g.appendChild(svgEl('text', {
        x: p.x - 32,
        y: p.y + 4,
        'font-family': 'IBM Plex Mono',
        'font-size': '11',
        'font-weight': '600',
        fill: '#181C22',
      }, `${n.label} · ${wDeg}°`));

      const comp = vd.components[n.componentId];
      g.addEventListener('mouseenter', () => {
        this._highlightVertices(comp ? [...comp.tNodeIds, ...comp.sNodeIds] : [n.id]);
        this.dom.hoverReadout.textContent =
          `Node ${n.label} (${info.label}, ω = ${wDeg}°, deg ${n.degree}) | Component #${n.componentId + 1}: T-corners=${comp?.tCornerCount}, S-corners=${comp?.sCornerCount} (${comp?.summary})`;
      });
      g.addEventListener('mouseleave', () => this._clearHighlights());
      svg.appendChild(g);
    };

    nodesT.forEach(drawNode);
    nodesS.forEach(drawNode);
  }

  _renderED(ed) {
    const svg = this.dom.svgED;
    svg.innerHTML = '';

    const nodesT = ed.nodesT.slice().sort((a, b) => (a.chainId ?? 0) - (b.chainId ?? 0));
    const nodesS = ed.nodesS.slice().sort((a, b) => (a.chainId ?? 0) - (b.chainId ?? 0));

    const maxRows = Math.max(nodesT.length, nodesS.length, 4);
    const rowH = 34;
    const padTop = 44;
    const height = Math.max(320, padTop + maxRows * rowH + 30);
    svg.setAttribute('viewBox', `0 0 560 ${height}`);

    svg.appendChild(svgEl('text', { x: 110, y: 24, 'text-anchor': 'middle', 'font-family': 'IBM Plex Mono', 'font-size': '11', 'font-weight': '600', fill: '#5A6270' }, 'Edges of G_T (+ Flat Virtual)'));
    svg.appendChild(svgEl('text', { x: 450, y: 24, 'text-anchor': 'middle', 'font-family': 'IBM Plex Mono', 'font-size': '11', 'font-weight': '600', fill: '#5A6270' }, 'Edges of G_S (+ Flat Virtual)'));

    const pos = new Map();
    nodesT.forEach((n, i) => pos.set(n.id, { x: 115, y: padTop + i * rowH + 12 }));
    nodesS.forEach((n, i) => pos.set(n.id, { x: 445, y: padTop + i * rowH + 12 }));

    for (const link of ed.links) {
      const pT = pos.get(link.tNodeId);
      const pS = pos.get(link.sNodeId);
      if (!pT || !pS) continue;
      const line = svgEl('line', {
        x1: pT.x + 56,
        y1: pT.y,
        x2: pS.x - 56,
        y2: pS.y,
        stroke: link.color,
        'stroke-width': '2.2',
        'stroke-opacity': '0.82',
        style: 'cursor: pointer;',
      });
      line.addEventListener('mouseenter', () => {
        const tNode = ed.nodesT.find((n) => n.id === link.tNodeId);
        const sNode = ed.nodesS.find((n) => n.id === link.sNodeId);
        const edgeIds = [
          ...(tNode?.rawEdgeIds || []).map((id) => `ET:${id}`),
          ...(sNode?.rawEdgeIds || []).map((id) => `ES:${id}`),
        ];
        this._highlightEdges(edgeIds);
        this.dom.hoverReadout.textContent =
          `Piece P${link.pieceId + 1} side (len = ${link.length.toFixed(4)}): ${tNode?.label} ↔ ${sNode?.label} | Equal-length chain #${(link.chainId ?? 0) + 1}`;
      });
      line.addEventListener('mouseleave', () => this._clearHighlights());
      svg.appendChild(line);
    }

    const drawNode = (n) => {
      const p = pos.get(n.id);
      const stroke = n.kind === 'FLAT_VIRTUAL' ? '#8C6D1F' : n.kind === 'BOUNDARY' ? '#181C22' : '#25527A';
      const fill = n.kind === 'FLAT_VIRTUAL' ? '#FBF4E3' : '#FFFFFF';
      const g = svgEl('g', { style: 'cursor: pointer;' });
      g.appendChild(svgEl('rect', {
        x: p.x - 62,
        y: p.y - 12,
        width: 124,
        height: 24,
        rx: 4,
        fill,
        stroke,
        'stroke-width': n.kind === 'FLAT_VIRTUAL' ? '1.6' : '1.3',
        'stroke-dasharray': n.kind === 'FLAT_VIRTUAL' ? '4 2' : 'none',
      }));
      const shortLabel = n.label.length > 12 ? `${n.label.slice(0, 11)}…` : n.label;
      g.appendChild(svgEl('text', {
        x: p.x,
        y: p.y + 4,
        'text-anchor': 'middle',
        'font-family': 'IBM Plex Mono',
        'font-size': '10.5',
        'font-weight': '500',
        fill: '#181C22',
      }, `${shortLabel} (${n.length.toFixed(2)})`));

      g.addEventListener('mouseenter', () => {
        const edgeIds = n.rawEdgeIds.map((id) => `${n.side === 'T' ? 'ET' : 'ES'}:${id}`);
        this._highlightEdges(edgeIds);
        this.dom.hoverReadout.textContent =
          `Edge node ${n.label} [${n.kind}], length = ${n.length.toFixed(5)}, deg = ${n.degree} in ℰ𝒟`;
      });
      g.addEventListener('mouseleave', () => this._clearHighlights());
      svg.appendChild(g);
    };

    nodesT.forEach(drawNode);
    nodesS.forEach(drawNode);
  }

  _renderEquations(ed) {
    const sol = ed.linearSolution;
    this.dom.edDofMeta.textContent = sol.consistent
      ? `${sol.pivotCols.length} pivot eqs · ${sol.freeCols.length} free edge var(s) · ${sol.determinedVars.size} exact lengths deduced`
      : `Contradiction: ${sol.reason}`;

    const container = this.dom.equationsList;
    container.innerHTML = '';

    if (!sol.consistent) {
      const chip = document.createElement('div');
      chip.className = 'eq-chip';
      chip.style.borderColor = '#C64A27';
      chip.textContent = sol.reason;
      container.appendChild(chip);
      return;
    }

    for (const line of sol.formattedEquations) {
      const chip = document.createElement('div');
      chip.className = 'eq-chip';
      chip.textContent = line;
      container.appendChild(chip);
    }
  }

  _highlightVertices(ids) {
    const set = new Set(ids);
    for (const svg of [this.dom.svgGT, this.dom.svgGS]) {
      svg.querySelectorAll('.mini-vertex').forEach((g) => {
        const vid = g.getAttribute('data-vertex-id');
        const hit = set.has(vid);
        g.style.opacity = hit ? '1' : '0.28';
        const circle = g.querySelector('circle');
        if (circle) circle.setAttribute('r', hit ? '8.5' : '5.5');
      });
    }
  }

  _highlightEdges(ids) {
    const set = new Set(ids);
    for (const svg of [this.dom.svgGT, this.dom.svgGS]) {
      svg.querySelectorAll('.mini-edge').forEach((line) => {
        const eid = line.getAttribute('data-edge-id');
        const hit = set.has(eid);
        line.setAttribute('stroke', hit ? '#C64A27' : '#C9BFAF');
        line.setAttribute('stroke-width', hit ? '4.0' : '1.4');
      });
    }
  }

  _clearHighlights() {
    for (const svg of [this.dom.svgGT, this.dom.svgGS]) {
      svg.querySelectorAll('.mini-vertex').forEach((g) => {
        g.style.opacity = '1';
        const circle = g.querySelector('circle');
        if (circle) circle.setAttribute('r', '5.5');
      });
      svg.querySelectorAll('.mini-edge').forEach((line) => {
        line.setAttribute('stroke', '#4E5663');
        line.setAttribute('stroke-width', '1.8');
      });
    }
  }
}
