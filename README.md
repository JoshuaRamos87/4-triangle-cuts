# 4-Triangle Cuts — Haberdasher's Puzzle Lab & Automated 4-Piece Search

A zero-build, pure **HTML + CSS + ES-Module JavaScript** browser application for exploring the open uniqueness conjecture of **Henry Ernest Dudeney's 1902 Haberdasher's Puzzle**: whether any other 4-piece polygonal dissection exists between an equilateral triangle $T$ and an equal-area square $S$ (under classic rigid motions without flipping, plus an optional reflection toggle).

Grounded in the **matching-diagram framework** introduced by Erik D. Demaine, Tonan Kamata, and Ryuhei Uehara ([arXiv:2412.03865](https://arxiv.org/abs/2412.03865); ITCS 2026).

## Features

1. **Interactive Dissection Workbench**
   - Exact closed-form Dudeney 1902 hinged dissection (plus horizontal mirror toggle) with continuous $T \leftrightarrow S$ hinged animation and cut-graph vertex-type overlay (Types 1–6).
   - **Custom Cut & Rearrange Sandbox**: slice $T$ with straight cuts (magnetic snapping to boundary sides, corners, midpoints, and existing cuts), drag/rotate/flip pieces onto $S$, view exact triangulation-clipped coverage & overlap metrics, and run a local pose optimizer.
2. **Live Matching Diagrams ($\mathcal{VD}$ & $\mathcal{ED}$)**
   - Extracts cut graphs $G_T$ and $G_S$, classifies every vertex into Demaine–Kamata–Uehara's 6 vertex types, and renders interactive SVG bipartite diagrams for both the **Vertex Matching Diagram ($\mathcal{VD}$)** and **Edge Matching Diagram ($\mathcal{ED}$)** with cross-highlighting on $G_T$ and $G_S$.
   - Verifies **Lemma 18** (component angle-weight balance) and displays the Reduced Row Echelon Form (RREF) edge-length linear system over $\mathbb{Q}(3^{1/4})$.
3. **Automated 4-Piece Search Engine (Web Worker + Multi-Core CLI)**
   - **Combinatorial Matching-Diagram Enumerator**: Enumerates **11 planar 4-face cut-graph skeleton families** (`H-TREE`, `CROSS-X`, `3-CHORD-PAR`, `3-CHORD-STAR`, `Y-CHORD`, `INSCRIBED-TRI`, `RING-3SPOKE`, `FAN-3`, `ZIGZAG-3`, `V-PLUS-CHORD`, `V-PLUS-T`), supports **corner-incident cuts** (splitting $60^\circ$ or $90^\circ$ corners) and optional degree-2 paired-vertex subdivisions (`k = 0` or `k = 1`), runs a 5-stage algebraic pruning funnel (Lemma 14 → Face Multisets → $\mathcal{VD}$ & Lemma 18 → $\mathcal{ED}$ $\mathbb{Q}(3^{1/4})$ symbolic solver → damped Levenberg–Marquardt 2D geometric realization), and includes a built-in golden check that organically rediscovers Dudeney's dissection.
   - **Parametric Continuous Explorer**: Sweeps a continuous perturbation around Dudeney's cuts to plot its geometric rigidity profile and samples generalized 3-cut families.
   - **Rule Toggle**: Switch between strict rigid motions (no flipping) and reflections allowed, plus JSON export/import.

## Running Locally

Because the app uses native ES modules and an ES-module Web Worker, serve it over HTTP from the repository root:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080` in your browser (or deploy directly via **GitHub Pages** with zero build step).

## Multi-Core CLI Hunter (Node.js)

Run deeper parallel sweeps across all CPU cores using `worker_threads` and export importable JSON reports:

```bash
# All 11 families + corner-incident cuts (strict rigid motions)
node scripts/hunt.mjs --out=hunt-rigid.json

# Include piece reflections (flipping) and k=1 bent cuts
node scripts/hunt.mjs --flip --subdiv=1 --out=hunt-flip.json

# Deeper multi-start thoroughness on close calls
node scripts/hunt.mjs --flip --restarts=8 --deep-threshold=0.75 --deep-restarts=40 --out=hunt-deep.json
```

## Running Automated Tests

Uses Node.js's built-in test runner (Node 20+, zero dependencies):

```bash
node --test tests/*.test.js
```
