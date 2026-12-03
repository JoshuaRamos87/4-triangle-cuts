#!/usr/bin/env node
/**
 * Multi-Core CLI Hunter for 4-Piece Triangle-to-Square Dissections.
 *
 * Uses Node.js worker_threads to shard the exact same matching-diagram search engine
 * across all available CPU cores, hunting across all 11 planar 4-face families,
 * corner-incident cuts, optional piece reflections (flipping), and optional k=1 bends.
 *
 * Usage:
 *   node scripts/hunt.mjs [--flip] [--no-corner-cuts] [--subdiv=1] [--restarts=N] [--deep-threshold=X] [--deep-restarts=N] [--threads=8] [--families=H-TREE,CROSS-X,...] [--out=report.json]
 */

import os from 'node:os';
import fs from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { CombinatorialSearchEngine } from '../src/search/searchPipeline.js';
import { SKELETON_FAMILIES } from '../src/search/skeletonEnumerator.js';

const __filename = fileURLToPath(import.meta.url);

if (!isMainThread) {
  const { config } = workerData;
  const engine = new CombinatorialSearchEngine(config);
  const t0 = Date.now();
  let lastReportedSolCount = 0;
  while (!engine.stats.done) {
    engine.step(32);
    const newSols = engine.verifiedSolutions.slice(lastReportedSolCount);
    lastReportedSolCount = engine.verifiedSolutions.length;
    parentPort.postMessage({
      type: 'PROGRESS',
      shardIndex: config.shardIndex,
      progress: engine.getSnapshot().progress,
      verifiedCount: engine.verifiedSolutions.length,
      novelCount: engine.stats.novelCandidates,
      newSolutions: newSols,
    });
  }
  const snap = engine.getSnapshot();
  parentPort.postMessage({
    type: 'DONE',
    shardIndex: config.shardIndex,
    elapsedMs: Date.now() - t0,
    snapshot: snap,
  });
} else {
  runMain();
}

function parseArgs(argv) {
  const opts = {
    allowFlip: false,
    allowCornerCuts: true,
    maxSubdivisions: 0,
    maxRestarts: 3,
    deepRetryThreshold: 0.55,
    deepRestarts: 24,
    deepMaxIters: 100,
    threads: Math.max(1, Math.min(os.cpus().length, 16)),
    families: SKELETON_FAMILIES.map((f) => f.id),
    outFile: null,
  };

  for (const arg of argv) {
    if (arg === '--flip') opts.allowFlip = true;
    else if (arg === '--no-corner-cuts') opts.allowCornerCuts = false;
    else if (arg.startsWith('--subdiv=')) opts.maxSubdivisions = Number(arg.split('=')[1]) || 0;
    else if (arg.startsWith('--restarts=')) opts.maxRestarts = Math.max(1, Number(arg.split('=')[1]) || 3);
    else if (arg.startsWith('--deep-threshold=')) {
      const v = Number(arg.split('=')[1]);
      if (Number.isFinite(v) && v >= 0) opts.deepRetryThreshold = v;
    } else if (arg.startsWith('--deep-restarts=')) {
      const v = Number(arg.split('=')[1]);
      if (Number.isFinite(v) && v >= 0) opts.deepRestarts = v;
    } else if (arg.startsWith('--deep-iters=')) {
      const v = Number(arg.split('=')[1]);
      if (Number.isFinite(v) && v >= 10) opts.deepMaxIters = v;
    } else if (arg.startsWith('--threads=')) opts.threads = Math.max(1, Number(arg.split('=')[1]) || 1);
    else if (arg.startsWith('--families=')) opts.families = arg.split('=')[1].split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg.startsWith('--out=')) opts.outFile = arg.split('=')[1];
  }
  return opts;
}

function runMain() {
  const opts = parseArgs(process.argv.slice(2));
  const tStart = Date.now();

  console.log('================================================================');
  console.log('  4-Triangle Cuts — Multi-Core 4-Piece Dissection Hunter');
  console.log('================================================================');
  console.log(`  Rule Mode     : ${opts.allowFlip ? 'Reflections ALLOWED (Flipping ON)' : 'Strict Rigid Motions (No Flipping)'}`);
  console.log(`  Corner Cuts   : ${opts.allowCornerCuts ? 'ENABLED (split 60°/90° corners)' : 'Disabled'}`);
  console.log(`  Subdivisions  : k = ${opts.maxSubdivisions}`);
  console.log(`  Initial Starts: ${opts.maxRestarts} | Deep Cutoff: < ${opts.deepRetryThreshold} (×${opts.deepRestarts} restarts)`);
  console.log(`  Families (${opts.families.length}) : ${opts.families.join(', ')}`);
  console.log(`  CPU Threads   : ${opts.threads}`);
  console.log('----------------------------------------------------------------');

  const shardProgress = new Array(opts.threads).fill(0);
  const completedSnapshots = [];
  const liveSeen = new Set();
  let finished = 0;

  let lastLog = 0;
  function maybeLogProgress() {
    const now = Date.now();
    if (now - lastLog < 1500) return;
    lastLog = now;
    const avgPct = (shardProgress.reduce((a, b) => a + b, 0) / opts.threads) * 100;
    const secs = ((now - tStart) / 1000).toFixed(1);
    process.stdout.write(`\r  Progress: ${avgPct.toFixed(1)}%  (${secs}s elapsed)   `);
  }

  for (let i = 0; i < opts.threads; i++) {
    const worker = new Worker(__filename, {
      workerData: {
        config: {
          families: opts.families,
          allowFlip: opts.allowFlip,
          allowCornerCuts: opts.allowCornerCuts,
          maxSubdivisions: opts.maxSubdivisions,
          maxRestarts: opts.maxRestarts,
          deepRetryThreshold: opts.deepRetryThreshold,
          deepRestarts: opts.deepRestarts,
          deepMaxIters: opts.deepMaxIters,
          shardIndex: i,
          shardCount: opts.threads,
          maxSamplePruned: 10,
          maxSurvivorsStored: 80,
        },
      },
    });

    worker.on('message', (msg) => {
      if (msg.type === 'PROGRESS') {
        shardProgress[msg.shardIndex] = msg.progress;
        if (msg.newSolutions && msg.newSolutions.length) {
          for (const sol of msg.newSolutions) {
            const key = `${sol.classification}:${sol.gTFamily}:${sol.gSFamily}:${sol.usesFlip ? 'F' : 'R'}`;
            if (!liveSeen.has(key)) {
              liveSeen.add(key);
              process.stdout.write('\r                                                        \r');
              console.log(`  ★ FOUND [${sol.classification}] ${sol.gTFamily} → ${sol.gSFamily} | fit=${(sol.coverageRatio * 100).toFixed(4)}% | res=${sol.residual.toExponential(2)} | ${sol.usesFlip ? 'FLIPPED' : 'RIGID'}`);
            }
          }
        }
        maybeLogProgress();
      } else if (msg.type === 'DONE') {
        shardProgress[msg.shardIndex] = 1;
        completedSnapshots.push(msg.snapshot);
        finished++;
        if (finished === opts.threads) {
          finishHunt(completedSnapshots, opts, Date.now() - tStart);
        }
      }
    });

    worker.on('error', (err) => {
      console.error(`\nWorker shard ${i} error:`, err);
      process.exitCode = 1;
    });
  }
}

function finishHunt(snapshots, opts, totalMs) {
  process.stdout.write('\r                                                        \r');

  const agg = {
    graphsTCount: snapshots[0]?.stats.graphsTCount || 0,
    graphsSCount: snapshots[0]?.stats.graphsSCount || 0,
    totalGraphPairs: 0,
    pairsEvaluated: 0,
    prunedLemma14: 0,
    prunedMultiset: 0,
    vdAssignmentsTested: 0,
    prunedVD: 0,
    edSystemsTested: 0,
    prunedEDIrrational: 0,
    prunedEDAlgebraic: 0,
    prunedEDBounds: 0,
    realizationsTested: 0,
    prunedRealization: 0,
    deepRetriesTriggered: 0,
    bestNearMissResidual: null,
    verifiedSolutions: 0,
    novelCandidates: 0,
    dudeneyRediscovered: false,
  };

  const allSolutions = [];
  const seenKeys = new Set();
  const nearMisses = [];
  const seenNearMissKeys = new Set();

  for (const snap of snapshots) {
    const s = snap.stats;
    agg.totalGraphPairs += s.totalGraphPairs;
    agg.pairsEvaluated += s.pairsEvaluated;
    agg.prunedLemma14 += s.prunedLemma14;
    agg.prunedMultiset += s.prunedMultiset;
    agg.vdAssignmentsTested += s.vdAssignmentsTested;
    agg.prunedVD += s.prunedVD;
    agg.edSystemsTested += s.edSystemsTested;
    agg.prunedEDIrrational += s.prunedEDIrrational;
    agg.prunedEDAlgebraic += s.prunedEDAlgebraic;
    agg.prunedEDBounds += s.prunedEDBounds;
    agg.realizationsTested += s.realizationsTested;
    agg.prunedRealization += s.prunedRealization;
    agg.deepRetriesTriggered += s.deepRetriesTriggered || 0;
    if (s.dudeneyRediscovered) agg.dudeneyRediscovered = true;

    for (const sol of snap.verifiedSolutions) {
      const key = `${sol.classification}:${sol.gTFamily}:${sol.gSFamily}:${sol.usesFlip ? 'F' : 'R'}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        allSolutions.push(sol);
      }
    }

    for (const nm of snap.survivingTopologies || []) {
      const key = `${nm.gTFamily}|${nm.gSFamily}|${(nm.faceMultiset || []).join(',')}|${nm.usesFlip ? 'F' : 'R'}|${nm.residual.toFixed(4)}`;
      if (!seenNearMissKeys.has(key)) {
        seenNearMissKeys.add(key);
        nearMisses.push(nm);
      }
    }
  }

  nearMisses.sort((a, b) => a.residual - b.residual);
  const topSurvivors = nearMisses.slice(0, 80);
  agg.bestNearMissResidual = topSurvivors[0]?.residual ?? null;
  agg.verifiedSolutions = allSolutions.length;
  agg.novelCandidates = allSolutions.filter((s) => s.classification === 'NOVEL_CANDIDATE').length;

  console.log(`Completed in ${(totalMs / 1000).toFixed(2)}s!`);
  console.log('');
  console.log('  FUNNEL SUMMARY');
  console.log(`  Enumerated Graphs      : ${agg.graphsTCount} T-graphs × ${agg.graphsSCount} S-graphs = ${agg.totalGraphPairs.toLocaleString()} pairs`);
  console.log(`  Stage 1 — Lemma 14     : ${agg.prunedLemma14.toLocaleString()} pruned`);
  console.log(`  Stage 2 — Multiset     : ${agg.prunedMultiset.toLocaleString()} pruned`);
  console.log(`  Stage 3 — VD/Lemma 18  : ${agg.prunedVD.toLocaleString()} / ${agg.vdAssignmentsTested.toLocaleString()} pruned`);
  console.log(`  Stage 4 — ED Q(3^1/4)  : ${(agg.prunedEDIrrational + agg.prunedEDAlgebraic + agg.prunedEDBounds).toLocaleString()} / ${agg.edSystemsTested.toLocaleString()} pruned (${agg.prunedEDIrrational} irrational, ${agg.prunedEDAlgebraic} algebraic, ${agg.prunedEDBounds} bounds)`);
  console.log(`  Stage 5 — 2D Closure   : ${agg.realizationsTested.toLocaleString()} tested → ${agg.prunedRealization.toLocaleString()} unrealizable`);
  console.log(`  Deep Retries Triggered : ${agg.deepRetriesTriggered.toLocaleString()}`);
  console.log(`  Golden Dudeney Check   : ${agg.dudeneyRediscovered ? 'PASS (Rediscovered ✓)' : 'Not in selected families'}`);
  console.log(`  Verified Solutions     : ${agg.verifiedSolutions} (${agg.novelCandidates} NOVEL CANDIDATES!)`);
  console.log('');

  for (const sol of allSolutions) {
    console.log(`  ★ [${sol.classification}] ${sol.gTFamily} → ${sol.gSFamily} | fit=${(sol.coverageRatio * 100).toFixed(4)}% | overlap=${(sol.overlapRatio * 100).toFixed(4)}% | res=${sol.residual.toExponential(2)} | ${sol.usesFlip ? 'FLIPPED' : 'RIGID'}`);
    if (sol.classification === 'NOVEL_CANDIDATE') {
      console.log('    Pieces (T):', JSON.stringify(sol.dissection.pieces.map((p) => p.trianglePoly.map((pt) => [Number(pt.x.toFixed(4)), Number(pt.y.toFixed(4))]))));
    }
  }

  if (topSurvivors.length > 0) {
    console.log('  TOP 5 CLOSEST NEAR-MISSES (sorted by lowest residual)');
    for (const nm of topSurvivors.slice(0, 5)) {
      const fitStr = nm.coverageRatio != null ? `${(nm.coverageRatio * 100).toFixed(2)}%` : '—';
      const ovlStr = nm.overlapRatio != null ? `${(nm.overlapRatio * 100).toFixed(2)}%` : '—';
      const deepTag = nm.deepRetried ? ' [deep-retried]' : '';
      console.log(`    • ${nm.gTFamily} → ${nm.gSFamily} [${(nm.faceMultiset || []).join(',')}] | res=${nm.residual.toFixed(4)} | fit=${fitStr} | ovl=${ovlStr} | ${nm.usesFlip ? 'FLIPPED' : 'RIGID'}${deepTag}`);
    }
    console.log('');
  }

  if (opts.outFile) {
    const report = {
      exportedAt: new Date().toISOString(),
      app: '4-triangle-cuts-cli',
      options: opts,
      elapsedMs: totalMs,
      searchSnapshot: {
        mode: 'combinatorial',
        config: opts,
        progress: 1,
        stats: { ...agg, done: true },
        verifiedSolutions: allSolutions,
        survivingTopologies: topSurvivors,
        samplePruned: snapshots.flatMap((s) => s.samplePruned).slice(0, 40),
      },
    };
    fs.writeFileSync(opts.outFile, JSON.stringify(report, null, 2));
    console.log(`\nSaved importable JSON report to ${opts.outFile}`);
  }
}
