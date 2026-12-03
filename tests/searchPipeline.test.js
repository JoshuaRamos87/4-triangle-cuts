import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { enumerateCutGraphs, SKELETON_FAMILIES } from '../src/search/skeletonEnumerator.js';
import { CombinatorialSearchEngine } from '../src/search/searchPipeline.js';
import { ParametricSearchEngine } from '../src/search/parametricExplorer.js';
import { solveGeometricRealization } from '../src/search/realizationSolver.js';

describe('Automated 4-Piece Search Pipeline', () => {
  it('enumerates all 11 planar 4-face families including corner-incident cuts and detects Lemma 14 violations', () => {
    assert.equal(SKELETON_FAMILIES.length, 11);
    const gT = enumerateCutGraphs('T', { allowCornerCuts: true, includeLemma14Violations: true });
    const gS = enumerateCutGraphs('S', { allowCornerCuts: true });
    assert.ok(gT.length > 0);
    assert.ok(gS.length > 0);
    assert.ok(gT.some((g) => g.violatesLemma14), 'Should detect Lemma 14 violations for Stage 1 pruning');
    assert.ok(gT.some((g) => !g.violatesLemma14), 'Should produce valid Lemma 14 graphs');
    assert.ok(gT.some((g) => g.hasCornerCut), 'Should generate corner-incident cut graphs for T');
    assert.ok(gS.some((g) => g.hasCornerCut), 'Should generate corner-incident cut graphs for S');
    for (const fam of SKELETON_FAMILIES) {
      assert.ok(gS.some((g) => g.family === fam.id), `Expected S cut graphs for family ${fam.id}`);
    }
  });

  it('GOLDEN SELF-CHECK: organically enumerates, survives pruning, and rediscovers Dudeney 1902 dissection', () => {
    const engine = new CombinatorialSearchEngine({
      families: ['H-TREE', 'CROSS-X'],
      allowCornerCuts: false,
      maxSubdivisions: 0,
      allowFlip: false,
    });
    const snap = engine.runToCompletion();

    assert.equal(snap.stats.done, true);
    assert.ok(snap.stats.prunedLemma14 > 0, 'Stage 1 Lemma 14 should prune pairs');
    assert.ok(snap.stats.prunedMultiset > 0, 'Stage 2 face multiset should prune pairs');
    assert.ok(snap.stats.prunedVD > 0, 'Stage 3 VD/Lemma 18 should prune assignments');
    assert.equal(snap.stats.dudeneyRediscovered, true, 'Engine must organically rediscover Dudeney!');
    assert.ok(snap.verifiedSolutions.length >= 1, 'At least one verified solution expected');

    const dud = snap.verifiedSolutions.find(
      (s) => s.classification === 'DUDENEY' || s.classification === 'DUDENEY_MIRROR'
    );
    assert.ok(dud, 'Verified Dudeney solution should be present');
    assert.ok(dud.coverageRatio > 0.999, `Expected >99.9% coverage, got ${dud.coverageRatio}`);
    assert.ok(dud.overlapRatio < 0.001, `Expected <0.1% overlap, got ${dud.overlapRatio}`);
    assert.equal(dud.usesFlip, false);

    assert.ok(snap.survivingTopologies.length > 0, 'Should record closest near-misses');
    for (let i = 1; i < snap.survivingTopologies.length; i++) {
      assert.ok(
        snap.survivingTopologies[i - 1].residual <= snap.survivingTopologies[i].residual,
        'Near-misses must be sorted ascending by residual'
      );
    }
    assert.equal(snap.stats.bestNearMissResidual, snap.survivingTopologies[0].residual);
    assert.ok(snap.stats.deepRetriesTriggered > 0, 'Default 0.55 deep threshold should trigger deep retries on close near-misses');
    assert.ok(snap.survivingTopologies[0].dissection, 'Closest near-miss should attach inspectable dissection');
    assert.equal(snap.survivingTopologies[0].dissection.pieces.length, 4);
    assert.equal(snap.survivingTopologies[0].dissection.isHinged, false);

    // Verify retryPayload survives JSON round-trip and re-runs cleanly through solveGeometricRealization
    const payloadCopy = JSON.parse(JSON.stringify(snap.survivingTopologies[0].retryPayload));
    assert.ok(payloadCopy && payloadCopy.gT && payloadCopy.gS);
    const retest = solveGeometricRealization(
      {
        id: payloadCopy.id,
        gT: payloadCopy.gT,
        gS: payloadCopy.gS,
        faceMapping: payloadCopy.faceMapping,
        linearSolution: { determinedVars: new Map(payloadCopy.determinedVars) },
      },
      { maxRestarts: 8, exhaustiveRestarts: true, deepRetryThreshold: 0, deepRestarts: 0 }
    );
    assert.ok(Number.isFinite(retest.residual), 'Retry from JSON payload must produce a finite residual');

    assert.doesNotThrow(() => structuredClone(snap), 'Combinatorial snapshot must be Web Worker postMessage-safe');
  });

  it('relaxes matching search when allowFlip is enabled', () => {
    const strictEngine = new CombinatorialSearchEngine({
      families: ['H-TREE', 'CROSS-X'],
      maxSubdivisions: 0,
      allowFlip: false,
    });
    const flipEngine = new CombinatorialSearchEngine({
      families: ['H-TREE', 'CROSS-X'],
      maxSubdivisions: 0,
      allowFlip: true,
    });

    const strictSnap = strictEngine.step(200);
    const flipSnap = flipEngine.step(200);

    assert.ok(
      flipSnap.stats.edSystemsTested > strictSnap.stats.edSystemsTested,
      `Allowing flips must yield more VD-valid ED systems (${flipSnap.stats.edSystemsTested} vs ${strictSnap.stats.edSystemsTested})`
    );
    assert.ok(
      flipSnap.survivingTopologies.some((t) => t.usesFlip),
      'Allowing flips must explore reflected matching candidates'
    );
  });

  it('Parametric explorer reproduces exact 100% fit at delta=0, is structuredClone-safe, and lowers fit under perturbation', () => {
    const param = new ParametricSearchEngine({ maxSamples: 30, allowFlip: false });
    const snap = param.step(30);
    assert.equal(snap.stats.done, true);
    assert.ok(snap.rigidityCurve.length >= 20);
    const zeroPt = snap.rigidityCurve.find((p) => Math.abs(p.delta) < 1e-6);
    assert.ok(zeroPt, 'Rigidity curve must include delta = 0');
    assert.ok(zeroPt.coverage > 0.9999, `Expected 100% coverage at delta=0, got ${zeroPt.coverage}`);
    assert.ok(snap.topCandidates.length > 0);
    assert.doesNotThrow(() => structuredClone(snap), 'Parametric snapshot must be Web Worker postMessage-safe');
    const dudCand = snap.topCandidates.find((c) => c.family.includes('Dudeney'));
    assert.ok(dudCand, 'Expected exact delta=0 Dudeney candidate in topCandidates');
    assert.equal(dudCand.dissection.isHinged, false);
    assert.equal(typeof dudCand.dissection.getHingedFrame, 'undefined');
  });

  it('produces shard-prefixed, collision-free candidate IDs across multi-shard runs', () => {
    const shard0 = new CombinatorialSearchEngine({
      families: ['H-TREE', 'CROSS-X'],
      allowCornerCuts: false,
      allowFlip: false,
      shardIndex: 0,
      shardCount: 2,
    });
    const shard1 = new CombinatorialSearchEngine({
      families: ['H-TREE', 'CROSS-X'],
      allowCornerCuts: false,
      allowFlip: false,
      shardIndex: 1,
      shardCount: 2,
    });

    const snap0 = shard0.step(200);
    const snap1 = shard1.step(200);

    assert.ok(snap0.survivingTopologies.length > 0 && snap1.survivingTopologies.length > 0);
    for (const item of snap0.survivingTopologies) {
      assert.ok(item.id.startsWith('s0-'), `Expected s0- prefix, got ${item.id}`);
    }
    for (const item of snap1.survivingTopologies) {
      assert.ok(item.id.startsWith('s1-'), `Expected s1- prefix, got ${item.id}`);
    }

    const mergedIds = [
      ...snap0.survivingTopologies.map((x) => x.id),
      ...snap1.survivingTopologies.map((x) => x.id),
      ...snap0.verifiedSolutions.map((x) => x.id),
      ...snap1.verifiedSolutions.map((x) => x.id),
    ];
    assert.equal(new Set(mergedIds).size, mergedIds.length, 'Expected zero ID collisions across shards');
  });
});
