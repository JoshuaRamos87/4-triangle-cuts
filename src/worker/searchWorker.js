/**
 * ES-Module Web Worker for non-blocking 4-piece dissection search.
 * Supports Combinatorial Matching-Diagram Enumeration and Parametric Continuous Exploration.
 */

import { CombinatorialSearchEngine } from '../search/searchPipeline.js';
import { ParametricSearchEngine } from '../search/parametricExplorer.js';

let mode = 'combinatorial';
let engine = new CombinatorialSearchEngine();
let running = false;
let timerId = null;

function postSnapshot(eventType = 'PROGRESS') {
  self.postMessage({
    type: eventType,
    payload: engine.getSnapshot(),
  });
}

function tick() {
  if (!running) return;
  const batch = mode === 'combinatorial' ? 12 : 4;
  const snap = engine.step(batch);
  postSnapshot(snap.stats.done ? 'DONE' : 'PROGRESS');
  if (snap.stats.done) {
    running = false;
    timerId = null;
    return;
  }
  timerId = setTimeout(tick, 16);
}

function stopLoop() {
  running = false;
  if (timerId !== null) {
    clearTimeout(timerId);
    timerId = null;
  }
}

self.onmessage = (e) => {
  const { type, config, silent } = e.data || {};

  switch (type) {
    case 'CONFIGURE': {
      stopLoop();
      mode = config?.mode || mode;
      engine =
        mode === 'parametric'
          ? new ParametricSearchEngine(config)
          : new CombinatorialSearchEngine(config);
      postSnapshot('CONFIGURED');
      break;
    }

    case 'START': {
      if (config) {
        const nextMode = config.mode || mode;
        if (nextMode !== mode) {
          mode = nextMode;
          engine =
            mode === 'parametric'
              ? new ParametricSearchEngine(config)
              : new CombinatorialSearchEngine(config);
        } else if (engine.getSnapshot().stats.done) {
          engine.configure(config);
        }
      }
      if (!running) {
        running = true;
        tick();
      }
      break;
    }

    case 'PAUSE': {
      stopLoop();
      if (!silent) {
        postSnapshot('PAUSED');
      }
      break;
    }

    case 'STEP': {
      stopLoop();
      const snap = engine.step(mode === 'combinatorial' ? 6 : 2);
      postSnapshot(snap.stats.done ? 'DONE' : 'PROGRESS');
      break;
    }

    case 'RESET': {
      stopLoop();
      engine.reset();
      postSnapshot('RESET');
      break;
    }

    default:
      break;
  }
};
