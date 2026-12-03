/**
 * Interactive High-DPI HTML5 Canvas Workbench:
 *   - Left stage: Equilateral Triangle T (exact cuts, vertex-type markers T1-T6, custom cut drawer)
 *   - Right stage: Square S assembly & continuous Hinged Morph stage / interactive drag-rotate-flip sandbox
 */

import {
  SQRT3,
  SQ_SIDE,
  TRI_SIDE,
  createEquilateralTriangle,
  createEqualAreaSquare,
  dist,
  sub,
  add,
  scale,
  lerpPoint,
  projectPointToSegment,
  polygonCentroid,
  polygonArea,
  ensureCCW,
  transformPolygon,
  pointInPolygon,
  rotatePoint,
} from '../math/geometry.js';
import {
  subdividePolygonWithSegments,
  evaluateSquarePlacement,
  optimizePiecePlacements,
} from '../math/polygonOps.js';
import { VERTEX_TYPES } from '../math/cutGraph.js';
import { createDudeneyDissection, PIECE_COLORS, PIECE_NAMES } from '../math/dudeney.js';

export class WorkbenchCanvas {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    this.mode = 'dudeney'; // 'dudeney' | 'sandbox'
    this.sandboxTool = 'cut'; // 'cut' | 'arrange'
    this.allowFlip = false;
    this.showVertices = true;
    this.showHinges = true;

    this.dissection = createDudeneyDissection({ mirrored: false });
    this.cutGraphT = null;
    this.cutGraphS = null;
    this.morphT = 0; // 0 -> triangle, 1 -> square
    this.playing = false;
    this.playDir = 1;
    this.rafId = null;
    this.lastFrameTime = 0;

    // Sandbox state
    this.sandboxCuts = [];
    this.sandboxPieces = []; // { id, name, color, trianglePoly, transform, squarePoly }
    this.selectedPieceIdx = -1;

    // Interaction state
    this.dragCutStart = null;
    this.dragCutEnd = null;
    this.hoverSnapPt = null;
    this.dragPieceMode = null; // 'move' | 'rotate'
    this.dragPieceOffset = null;
    this.dragStartAngle = 0;
    this.dragPieceInitAngle = 0;

    this._initLayout();
    this._bindEvents();
    this.render();
  }

  _initLayout() {
    // Logical coordinate space 960 x 540
    this.width = 960;
    this.height = 540;

    // Left viewport (Triangle T): centered at (245, 295)
    this.triView = { cx: 245, cy: 300, scale: 185 };
    // Right viewport (Square S / Hinged Stage): centered at (715, 295)
    this.sqView = { cx: 715, cy: 295, scale: 185 };
  }

  // World <-> Canvas coordinate helpers (Y-up in math, Y-down in canvas)
  triToCanvas(p) {
    // Center triangle centroid (1, sqrt(3)/3) at triView
    const cx = 1.0;
    const cy = SQRT3 / 3;
    return {
      x: this.triView.cx + (p.x - cx) * this.triView.scale,
      y: this.triView.cy - (p.y - cy) * this.triView.scale,
    };
  }

  canvasToTri(pt) {
    const cx = 1.0;
    const cy = SQRT3 / 3;
    return {
      x: (pt.x - this.triView.cx) / this.triView.scale + cx,
      y: -(pt.y - this.triView.cy) / this.triView.scale + cy,
    };
  }

  sqToCanvas(p) {
    const cx = SQ_SIDE / 2;
    const cy = SQ_SIDE / 2;
    return {
      x: this.sqView.cx + (p.x - cx) * this.sqView.scale,
      y: this.sqView.cy - (p.y - cy) * this.sqView.scale,
    };
  }

  canvasToSq(pt) {
    const cx = SQ_SIDE / 2;
    const cy = SQ_SIDE / 2;
    return {
      x: (pt.x - this.sqView.cx) / this.sqView.scale + cx,
      y: -(pt.y - this.sqView.cy) / this.sqView.scale + cy,
    };
  }

  setDissection(dissection, cutGraphT = null, cutGraphS = null) {
    this.dissection = dissection;
    this.cutGraphT = cutGraphT;
    this.cutGraphS = cutGraphS;
    this.selectedPieceIdx = -1;
    this.stopMorphAnimation();
    this.morphT = dissection.isHinged ? this.morphT : 1;
    this.render();
  }

  setCutGraphs(gT, gS) {
    this.cutGraphT = gT;
    this.cutGraphS = gS;
    this.render();
  }

  setMode(mode) {
    this.mode = mode;
    this.stopMorphAnimation();
    if (mode === 'sandbox' && this.sandboxPieces.length === 0) {
      this.seedFromCurrentDissection();
    }
    this.render();
  }

  setSandboxTool(tool) {
    this.sandboxTool = tool;
    this.dragCutStart = null;
    this.dragCutEnd = null;
    this.canvas.style.cursor = tool === 'cut' ? 'crosshair' : 'default';
    this.render();
  }

  setAllowFlip(allow) {
    this.allowFlip = !!allow;
    if (!this.allowFlip && this.mode === 'sandbox') {
      // Unflip any flipped sandbox pieces when strict mode is re-engaged
      let changed = false;
      for (const p of this.sandboxPieces) {
        if (p.transform.flipped) {
          p.transform.flipped = false;
          p.squarePoly = ensureCCW(transformPolygon(p.trianglePoly, p.transform));
          changed = true;
        }
      }
      if (changed) this._emitSandboxDissection();
    }
    this.render();
  }

  setShowVertices(flag) {
    this.showVertices = !!flag;
    this.render();
  }

  setShowHinges(flag) {
    this.showHinges = !!flag;
    this.render();
  }

  setMorphT(t) {
    this.morphT = Math.max(0, Math.min(1, t));
    this.render();
  }

  togglePlayMorph(onProgress) {
    if (this.playing) {
      this.stopMorphAnimation();
      return false;
    }
    this.playing = true;
    if (this.morphT >= 0.995) this.playDir = -1;
    else if (this.morphT <= 0.005) this.playDir = 1;
    this.lastFrameTime = performance.now();

    const loop = (now) => {
      if (!this.playing) return;
      const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;
      this.morphT += this.playDir * dt * 0.42;
      if (this.morphT >= 1) {
        this.morphT = 1;
        this.playDir = -1;
        this.playing = false;
      } else if (this.morphT <= 0) {
        this.morphT = 0;
        this.playDir = 1;
        this.playing = false;
      }
      if (onProgress) onProgress(this.morphT, this.playing);
      this.render();
      if (this.playing) this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
    return true;
  }

  stopMorphAnimation() {
    this.playing = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  selectPiece(idx) {
    this.selectedPieceIdx = idx;
    this.render();
    if (this.callbacks.onSelectionChange) {
      this.callbacks.onSelectionChange(this.selectedPieceIdx);
    }
  }

  // --- Sandbox operations ---

  seedFromCurrentDissection() {
    const src = this.dissection;
    this.sandboxCuts = (src.cuts || []).map((c) => ({ a: { ...c.a }, b: { ...c.b } }));
    this.sandboxPieces = src.pieces.map((p, idx) => ({
      id: idx,
      name: p.name || PIECE_NAMES[idx] || `Piece ${idx + 1}`,
      color: p.color || PIECE_COLORS[idx % PIECE_COLORS.length],
      trianglePoly: p.trianglePoly.map((pt) => ({ ...pt })),
      transform: { ...p.transform },
      squarePoly: p.squarePoly.map((pt) => ({ ...pt })),
    }));
    this.selectedPieceIdx = -1;
    this._emitSandboxDissection();
    this.render();
  }

  seedDudeneyCuts() {
    const dud = createDudeneyDissection({ mirrored: false });
    this.sandboxCuts = dud.cuts.map((c) => ({ a: { ...c.a }, b: { ...c.b } }));
    this.sandboxPieces = dud.pieces.map((p, idx) => ({
      id: idx,
      name: p.name,
      color: p.color,
      trianglePoly: p.trianglePoly.map((pt) => ({ ...pt })),
      transform: { ...p.transform },
      squarePoly: p.squarePoly.map((pt) => ({ ...pt })),
    }));
    this.selectedPieceIdx = -1;
    this._emitSandboxDissection();
    this.render();
  }

  undoCut() {
    if (this.sandboxCuts.length === 0) return;
    this.sandboxCuts.pop();
    this._rebuildSandboxPieces();
  }

  clearCuts() {
    this.sandboxCuts = [];
    this._rebuildSandboxPieces();
  }

  flipSelectedPiece() {
    if (!this.allowFlip) return;
    if (this.selectedPieceIdx < 0 || this.selectedPieceIdx >= this.sandboxPieces.length) return;
    const piece = this.sandboxPieces[this.selectedPieceIdx];
    const beforeC = polygonCentroid(piece.squarePoly);
    piece.transform.flipped = !piece.transform.flipped;
    let moved = ensureCCW(transformPolygon(piece.trianglePoly, piece.transform));
    const afterC = polygonCentroid(moved);
    // Keep visual centroid stationary when flipping
    piece.transform.tx += beforeC.x - afterC.x;
    piece.transform.ty += beforeC.y - afterC.y;
    piece.squarePoly = ensureCCW(transformPolygon(piece.trianglePoly, piece.transform));
    this._emitSandboxDissection();
    this.render();
  }

  optimizeSandboxFit() {
    if (this.sandboxPieces.length === 0) return;
    const sq = createEqualAreaSquare(TRI_SIDE);
    const opt = optimizePiecePlacements(
      this.sandboxPieces.map((p) => p.trianglePoly),
      this.sandboxPieces.map((p) => p.transform),
      sq,
      { iterations: 110, allowFlip: this.allowFlip }
    );
    this.sandboxPieces.forEach((p, idx) => {
      p.transform = opt.transforms[idx];
      p.squarePoly = ensureCCW(transformPolygon(p.trianglePoly, p.transform));
    });
    this._emitSandboxDissection();
    this.render();
  }

  _rebuildSandboxPieces() {
    const tri = createEquilateralTriangle(TRI_SIDE);
    const { faces } = subdividePolygonWithSegments(tri, this.sandboxCuts);
    const sqC = { x: SQ_SIDE / 2, y: SQ_SIDE / 2 };

    this.sandboxPieces = faces.map((poly, idx) => {
      const c = polygonCentroid(poly);
      const tf = {
        tx: sqC.x - c.x + ((idx % 2) - 0.5) * 0.16,
        ty: sqC.y - c.y + (Math.floor(idx / 2) - 0.5) * 0.16,
        angle: 0,
        flipped: false,
      };
      return {
        id: idx,
        name: PIECE_NAMES[idx] || `Piece ${idx + 1}`,
        color: PIECE_COLORS[idx % PIECE_COLORS.length],
        trianglePoly: poly,
        transform: tf,
        squarePoly: ensureCCW(transformPolygon(poly, tf)),
      };
    });
    this.selectedPieceIdx = -1;
    this._emitSandboxDissection();
    this.render();
  }

  _emitSandboxDissection() {
    const tri = createEquilateralTriangle(TRI_SIDE);
    const sq = createEqualAreaSquare(TRI_SIDE);
    const custom = {
      id: 'custom-sandbox',
      name: `Custom Sandbox (${this.sandboxPieces.length} pieces)`,
      triangle: tri,
      square: sq,
      pieces: this.sandboxPieces,
      cuts: this.sandboxCuts,
      isHinged: false,
    };
    this.dissection = custom;
    if (this.callbacks.onDissectionChange) {
      this.callbacks.onDissectionChange(custom);
    }
  }

  // --- Pointer Events ---

  _getCanvasPoint(evt) {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.width / rect.width;
    const scaleY = this.height / rect.height;
    return {
      x: (evt.clientX - rect.left) * scaleX,
      y: (evt.clientY - rect.top) * scaleY,
    };
  }

  _snapTriWorldPoint(wPt) {
    const tri = createEquilateralTriangle(TRI_SIDE);
    const snapRadius = 0.08;
    let best = wPt;
    let bestD = snapRadius;

    // 1. Snap to triangle corners and midpoints
    const targets = [
      tri[0], tri[1], tri[2],
      lerpPoint(tri[0], tri[1], 0.5),
      lerpPoint(tri[1], tri[2], 0.5),
      lerpPoint(tri[2], tri[0], 0.5),
    ];
    for (const c of this.sandboxCuts) {
      targets.push(c.a, c.b);
    }
    for (const t of targets) {
      const d = dist(wPt, t);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    if (best !== wPt) return { pt: best, snapped: true };

    // 2. Snap to triangle edges and existing cut segments
    const segs = [
      { a: tri[0], b: tri[1] },
      { a: tri[1], b: tri[2] },
      { a: tri[2], b: tri[0] },
      ...this.sandboxCuts,
    ];
    for (const seg of segs) {
      const pr = projectPointToSegment(wPt, seg.a, seg.b);
      if (pr.dist < bestD) {
        bestD = pr.dist;
        best = pr.point;
      }
    }
    return { pt: best, snapped: best !== wPt };
  }

  _getRotateHandleCanvasPos(piece) {
    const c = polygonCentroid(piece.squarePoly);
    const cc = this.sqToCanvas(c);
    const ang = piece.transform.angle || 0;
    const r = 46;
    return {
      cx: cc.x,
      cy: cc.y,
      hx: cc.x + Math.cos(-ang - Math.PI / 2) * r,
      hy: cc.y + Math.sin(-ang - Math.PI / 2) * r,
    };
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerdown', (evt) => {
      const pt = this._getCanvasPoint(evt);

      if (this.mode !== 'sandbox') return;

      // Left half: Draw Straight Cut
      if (pt.x < this.width * 0.5 && this.sandboxTool === 'cut') {
        const snap = this._snapTriWorldPoint(this.canvasToTri(pt));
        this.dragCutStart = snap.pt;
        this.dragCutEnd = snap.pt;
        this.canvas.setPointerCapture(evt.pointerId);
        this.render();
        return;
      }

      // Right half (or arrange tool): Move / Rotate Piece
      if (pt.x >= this.width * 0.48) {
        // Check rotation handle on selected piece first
        if (this.selectedPieceIdx >= 0 && this.selectedPieceIdx < this.sandboxPieces.length) {
          const piece = this.sandboxPieces[this.selectedPieceIdx];
          const h = this._getRotateHandleCanvasPos(piece);
          if (Math.hypot(pt.x - h.hx, pt.y - h.hy) <= 13) {
            this.dragPieceMode = 'rotate';
            this.dragStartAngle = Math.atan2(-(pt.y - h.cy), pt.x - h.cx);
            this.dragPieceInitAngle = piece.transform.angle || 0;
            this.canvas.setPointerCapture(evt.pointerId);
            return;
          }
        }

        // Hit-test pieces top-to-bottom
        const sqPt = this.canvasToSq(pt);
        let hitIdx = -1;
        for (let i = this.sandboxPieces.length - 1; i >= 0; i--) {
          if (pointInPolygon(sqPt, this.sandboxPieces[i].squarePoly, true, 0.02)) {
            hitIdx = i;
            break;
          }
        }
        this.selectPiece(hitIdx);
        if (hitIdx >= 0) {
          this.dragPieceMode = 'move';
          this.dragPieceOffset = {
            x: sqPt.x - this.sandboxPieces[hitIdx].transform.tx,
            y: sqPt.y - this.sandboxPieces[hitIdx].transform.ty,
          };
          this.canvas.setPointerCapture(evt.pointerId);
        }
      }
    });

    this.canvas.addEventListener('pointermove', (evt) => {
      const pt = this._getCanvasPoint(evt);
      if (this.mode !== 'sandbox') return;

      if (this.dragCutStart) {
        const snap = this._snapTriWorldPoint(this.canvasToTri(pt));
        this.dragCutEnd = snap.pt;
        this.hoverSnapPt = snap.snapped ? snap.pt : null;
        this.render();
        return;
      }

      if (this.dragPieceMode === 'move' && this.selectedPieceIdx >= 0) {
        const sqPt = this.canvasToSq(pt);
        const piece = this.sandboxPieces[this.selectedPieceIdx];
        piece.transform.tx = sqPt.x - this.dragPieceOffset.x;
        piece.transform.ty = sqPt.y - this.dragPieceOffset.y;
        piece.squarePoly = ensureCCW(transformPolygon(piece.trianglePoly, piece.transform));
        this._emitSandboxDissection();
        this.render();
        return;
      }

      if (this.dragPieceMode === 'rotate' && this.selectedPieceIdx >= 0) {
        const piece = this.sandboxPieces[this.selectedPieceIdx];
        const beforeC = polygonCentroid(piece.squarePoly);
        const h = this._getRotateHandleCanvasPos(piece);
        const currAng = Math.atan2(-(pt.y - h.cy), pt.x - h.cx);
        let nextAng = this.dragPieceInitAngle + (currAng - this.dragStartAngle);
        if (evt.shiftKey) {
          const snapStep = Math.PI / 12; // 15 deg
          nextAng = Math.round(nextAng / snapStep) * snapStep;
        }
        piece.transform.angle = nextAng;
        const moved = ensureCCW(transformPolygon(piece.trianglePoly, piece.transform));
        const afterC = polygonCentroid(moved);
        piece.transform.tx += beforeC.x - afterC.x;
        piece.transform.ty += beforeC.y - afterC.y;
        piece.squarePoly = ensureCCW(transformPolygon(piece.trianglePoly, piece.transform));
        this._emitSandboxDissection();
        this.render();
        return;
      }

      // Passive hover snap preview in cut mode
      if (this.sandboxTool === 'cut' && pt.x < this.width * 0.5) {
        const snap = this._snapTriWorldPoint(this.canvasToTri(pt));
        this.hoverSnapPt = snap.snapped ? snap.pt : null;
        this.render();
      } else if (this.hoverSnapPt) {
        this.hoverSnapPt = null;
        this.render();
      }
    });

    const endPointer = () => {
      if (this.dragCutStart && this.dragCutEnd) {
        if (dist(this.dragCutStart, this.dragCutEnd) > 0.06) {
          this.sandboxCuts.push({ a: this.dragCutStart, b: this.dragCutEnd });
          this._rebuildSandboxPieces();
        }
        this.dragCutStart = null;
        this.dragCutEnd = null;
        this.render();
      }
      this.dragPieceMode = null;
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);

    // Mouse wheel rotates selected piece smoothly in sandbox
    this.canvas.addEventListener('wheel', (evt) => {
      if (this.mode !== 'sandbox' || this.selectedPieceIdx < 0) return;
      evt.preventDefault();
      const piece = this.sandboxPieces[this.selectedPieceIdx];
      const beforeC = polygonCentroid(piece.squarePoly);
      const delta = (evt.deltaY > 0 ? -1 : 1) * (evt.shiftKey ? Math.PI / 12 : Math.PI / 60);
      piece.transform.angle = (piece.transform.angle || 0) + delta;
      const moved = ensureCCW(transformPolygon(piece.trianglePoly, piece.transform));
      const afterC = polygonCentroid(moved);
      piece.transform.tx += beforeC.x - afterC.x;
      piece.transform.ty += beforeC.y - afterC.y;
      piece.squarePoly = ensureCCW(transformPolygon(piece.trianglePoly, piece.transform));
      this._emitSandboxDissection();
      this.render();
    }, { passive: false });
  }

  // --- Rendering ---

  render() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(this.width * dpr);
    const targetH = Math.round(this.height * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);

    // Archival paper background
    ctx.fillStyle = '#FAF8F4';
    ctx.fillRect(0, 0, this.width, this.height);

    // Subtle vertical divider between Triangle stage and Square stage
    ctx.strokeStyle = '#E5DFD3';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(this.width / 2, 24);
    ctx.lineTo(this.width / 2, this.height - 24);
    ctx.stroke();

    // Stage headers
    ctx.fillStyle = '#5A6270';
    ctx.font = '600 11.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('EQUILATERAL TRIANGLE  T  (a = 2, area = √3)', 28, 34);
    let rightTitle = 'EQUAL-AREA SQUARE  S  (s = 3^¼ ≈ 1.3161)';
    if (this.mode === 'dudeney' && this.dissection.isHinged) {
      if (this.morphT <= 0.001) {
        rightTitle = 'HINGED MORPH  (0% — TRIANGLE T)';
      } else if (this.morphT < 0.999) {
        rightTitle = `HINGED MORPH  T → S  (${Math.round(this.morphT * 100)}%)`;
      }
    }
    ctx.fillText(rightTitle, this.width / 2 + 28, 34);

    // --- LEFT STAGE: Triangle T ---
    this._renderTriangleStage(ctx);

    // --- RIGHT STAGE: Square S or Hinged Morph ---
    this._renderSquareStage(ctx);

    ctx.restore();
  }

  _renderTriangleStage(ctx) {
    const tri = this.dissection.triangle || createEquilateralTriangle(TRI_SIDE);

    // Draw pieces inside T
    for (let i = 0; i < this.dissection.pieces.length; i++) {
      const piece = this.dissection.pieces[i];
      const isSelected = i === this.selectedPieceIdx;
      this._fillPolygon(
        ctx,
        piece.trianglePoly.map((p) => this.triToCanvas(p)),
        piece.color,
        isSelected ? 0.42 : 0.24,
        isSelected ? '#181C22' : piece.color,
        isSelected ? 2.4 : 1.6
      );
      // Piece label at centroid
      const c = this.triToCanvas(polygonCentroid(piece.trianglePoly));
      ctx.fillStyle = '#181C22';
      ctx.font = '600 12px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`P${i + 1}`, c.x, c.y);
    }

    // Crisp Triangle T outer boundary
    this._strokePolygon(
      ctx,
      tri.map((p) => this.triToCanvas(p)),
      '#181C22',
      2.2
    );

    // Draw Dudeney hinge pins on T if enabled
    if (this.showHinges && this.dissection.hinges && this.mode === 'dudeney') {
      for (const [label, pt] of Object.entries(this.dissection.hinges)) {
        const cp = this.triToCanvas(pt);
        this._drawHingePin(ctx, cp, label);
      }
    }

    // Draw Cut Graph Vertex Types (T1–T6) on T
    if (this.showVertices && this.cutGraphT) {
      for (const v of this.cutGraphT.vertices) {
        this._drawVertexBadge(ctx, this.triToCanvas(v), v.type, v.label);
      }
    }

    // Active drag cut preview in Sandbox
    if (this.mode === 'sandbox' && this.dragCutStart && this.dragCutEnd) {
      const a = this.triToCanvas(this.dragCutStart);
      const b = this.triToCanvas(this.dragCutEnd);
      ctx.save();
      ctx.strokeStyle = '#C64A27';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }

    if (this.mode === 'sandbox' && this.hoverSnapPt) {
      const sp = this.triToCanvas(this.hoverSnapPt);
      ctx.save();
      ctx.strokeStyle = '#C64A27';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _renderSquareStage(ctx) {
    const sq = this.dissection.square || createEqualAreaSquare(TRI_SIDE);

    // Unified Dudeney hinged rendering across all morphT in [0, 1] so t -> 1 lands seamlessly on S
    if (this.mode === 'dudeney' && this.dissection.isHinged) {
      const frame = this.dissection.getHingedFrame(this.morphT);
      const availW = this.width / 2 - 56;
      const availH = this.height - 96;
      const spanX = Math.max(0.5, frame.bounds.spanX);
      const spanY = Math.max(0.5, frame.bounds.spanY);
      const dynScale = Math.min(this.sqView.scale, availW / spanX, availH / spanY);

      const toRight = (p) => ({
        x: this.sqView.cx + (p.x - frame.bounds.cx) * dynScale,
        y: this.sqView.cy - (p.y - frame.bounds.cy) * dynScale,
      });

      const isComplete = this.morphT >= 0.999;
      const sqCanvas = sq.map(toRight);

      // Target Square S backdrop / dashed arrival guide
      ctx.save();
      ctx.beginPath();
      sqCanvas.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      if (isComplete) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
      } else {
        ctx.globalAlpha = 0.35 + 0.55 * this.morphT;
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.globalAlpha = 0.45 + 0.4 * this.morphT;
        ctx.strokeStyle = '#C9BFAF';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
      }
      ctx.restore();

      // Draw the 4 hinged pieces smoothly
      for (let i = 0; i < frame.pieces.length; i++) {
        const f = frame.pieces[i];
        const isSelected = i === this.selectedPieceIdx;
        const pts = f.poly.map(toRight);
        this._fillPolygon(
          ctx,
          pts,
          f.color,
          isSelected ? 0.42 : 0.26,
          isSelected ? '#181C22' : f.color,
          isSelected ? 2.4 : 1.6
        );

        const c = toRight(polygonCentroid(f.poly));
        ctx.fillStyle = '#181C22';
        ctx.font = '600 12px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`P${i + 1}`, c.x, c.y);
      }

      if (isComplete) {
        this._strokePolygon(ctx, sqCanvas, '#181C22', 2.2);
        if (this.showVertices && this.cutGraphS) {
          for (const v of this.cutGraphS.vertices) {
            this._drawVertexBadge(ctx, toRight(v), v.type, v.label);
          }
        }
      }

      if (this.showHinges && frame.hinges) {
        this._drawHingePin(ctx, toRight(frame.hinges.D), 'D');
        this._drawHingePin(ctx, toRight(frame.hinges.E), 'E');
        this._drawHingePin(ctx, toRight(frame.hinges.F), 'F');
      }
      return;
    }

    // Target Square S backdrop guide
    const sqCanvas = sq.map((p) => this.sqToCanvas(p));
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    sqCanvas.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Draw assembled pieces on Square S
    for (let i = 0; i < this.dissection.pieces.length; i++) {
      const piece = this.dissection.pieces[i];
      const isSelected = i === this.selectedPieceIdx;
      const pts = piece.squarePoly.map((p) => this.sqToCanvas(p));
      this._fillPolygon(
        ctx,
        pts,
        piece.color,
        isSelected ? 0.42 : 0.26,
        isSelected ? '#181C22' : piece.color,
        isSelected ? 2.4 : 1.6
      );

      const c = this.sqToCanvas(polygonCentroid(piece.squarePoly));
      ctx.fillStyle = '#181C22';
      ctx.font = '600 12px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const flipMark = piece.transform?.flipped ? ' ⇄' : '';
      ctx.fillText(`P${i + 1}${flipMark}`, c.x, c.y);
    }

    // Target Square S crisp outline
    this._strokePolygon(ctx, sqCanvas, '#181C22', 2.2);

    // Draw Cut Graph Vertex Types (T1–T6) on S
    if (this.showVertices && this.cutGraphS && this.mode === 'dudeney') {
      for (const v of this.cutGraphS.vertices) {
        this._drawVertexBadge(ctx, this.sqToCanvas(v), v.type, v.label);
      }
    }

    // Draw Rotation Handle for selected piece in Sandbox
    if (this.mode === 'sandbox' && this.selectedPieceIdx >= 0 && this.selectedPieceIdx < this.sandboxPieces.length) {
      const piece = this.sandboxPieces[this.selectedPieceIdx];
      const h = this._getRotateHandleCanvasPos(piece);
      ctx.save();
      ctx.strokeStyle = '#181C22';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(h.cx, h.cy);
      ctx.lineTo(h.hx, h.hy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#C64A27';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(h.hx, h.hy, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  _fillPolygon(ctx, pts, color, alpha, strokeColor, lineWidth) {
    if (pts.length < 3) return;
    ctx.save();
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }

  _strokePolygon(ctx, pts, color, lineWidth) {
    if (pts.length < 3) return;
    ctx.save();
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }

  _drawHingePin(ctx, pt, label) {
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#181C22';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#181C22';
    ctx.font = '600 10.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(label, pt.x, pt.y - 8);
    ctx.restore();
  }

  _drawVertexBadge(ctx, pt, typeKey, label) {
    const info = VERTEX_TYPES[typeKey] || VERTEX_TYPES.SIDE;
    ctx.save();
    ctx.fillStyle = info.color;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = info.color;
    ctx.font = '600 9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`${info.short}`, pt.x + 6, pt.y + 4);
    ctx.restore();
  }
}
