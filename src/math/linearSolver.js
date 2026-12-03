/**
 * Algebraic & numerical linear system solver over Q(3^(1/4)) for
 * Edge Matching Diagram (ED) length equations and Vertex Matching Diagram (VD) angle equations.
 *
 * Each RHS entry is represented as an exact pair [c, d] denoting:
 *     c + d * s,    where s = 3^(1/4) (side of equal-area square when triangle side a = 2).
 *
 * Because s = 3^(1/4) is irrational, any zero-row contradiction of the form
 *     0 = c + d * s  with c != 0 and d != 0
 * yields a symbolic irrationality proof (s = -c/d in Q, impossible!), matching
 * Section 4.2 of Demaine, Kamata, and Uehara (arXiv:2412.03865).
 */

import { SQ_SIDE, TRI_SIDE } from './geometry.js';

const RREF_EPS = 1e-10;

/**
 * Solve a linear system A * x = b_c + b_s * s
 * where:
 *   equations: Array<{ coeffs: number[], rhsConst: number, rhsS: number, label?: string }>
 *   numVars: number
 *   options: { upperBound?: number, minPositive?: number, varNames?: string[] }
 *
 * Returns:
 *   {
 *     consistent: boolean,
 *     reason: string | null,
 *     contradictionType: 'NONE' | 'ALGEBRAIC' | 'IRRATIONAL_RATIO' | 'NON_POSITIVE' | 'EXCEEDS_BOUND',
 *     pivotCols: number[],
 *     freeCols: number[],
 *     determinedVars: Map<number, { c: number, d: number, value: number }>,
 *     rrefRows: Array<{ coeffs: number[], c: number, d: number }>,
 *     formattedEquations: string[]
 *   }
 */
export function solveLinearSystemQ3Fourth(equations, numVars, options = {}) {
  const {
    upperBound = TRI_SIDE + 1e-6,
    minPositive = 1e-7,
    varNames = Array.from({ length: numVars }, (_, i) => `x${i}`),
  } = options;

  const m = equations.length;
  // Augmented matrix: [numVars columns | rhsConst | rhsS]
  const mat = equations.map((eq) => {
    const row = new Float64Array(numVars + 2);
    for (let j = 0; j < numVars; j++) {
      row[j] = eq.coeffs[j] || 0;
    }
    row[numVars] = eq.rhsConst || 0;
    row[numVars + 1] = eq.rhsS || 0;
    return row;
  });

  // Gauss-Jordan elimination to RREF
  let pivotRow = 0;
  const pivotCols = [];
  const pivotColSet = new Set();

  for (let col = 0; col < numVars && pivotRow < m; col++) {
    // Partial pivoting
    let bestRow = -1;
    let bestVal = RREF_EPS;
    for (let r = pivotRow; r < m; r++) {
      const av = Math.abs(mat[r][col]);
      if (av > bestVal) {
        bestVal = av;
        bestRow = r;
      }
    }
    if (bestRow === -1) continue;

    // Swap
    if (bestRow !== pivotRow) {
      const tmp = mat[pivotRow];
      mat[pivotRow] = mat[bestRow];
      mat[bestRow] = tmp;
    }

    // Normalize pivot row
    const piv = mat[pivotRow][col];
    for (let j = col; j < numVars + 2; j++) {
      mat[pivotRow][j] /= piv;
    }
    mat[pivotRow][col] = 1;

    // Eliminate all other rows
    for (let r = 0; r < m; r++) {
      if (r === pivotRow) continue;
      const factor = mat[r][col];
      if (Math.abs(factor) < RREF_EPS) continue;
      for (let j = col; j < numVars + 2; j++) {
        mat[r][j] -= factor * mat[pivotRow][j];
        if (Math.abs(mat[r][j]) < 1e-12) mat[r][j] = 0;
      }
      mat[r][col] = 0;
    }

    pivotCols.push(col);
    pivotColSet.add(col);
    pivotRow++;
  }

  const freeCols = [];
  for (let j = 0; j < numVars; j++) {
    if (!pivotColSet.has(j)) freeCols.push(j);
  }

  // Check zero rows for algebraic or irrationality contradictions
  for (let r = pivotRow; r < m; r++) {
    const c = mat[r][numVars];
    const d = mat[r][numVars + 1];
    const val = c + d * SQ_SIDE;
    if (Math.abs(c) > 1e-7 || Math.abs(d) > 1e-7) {
      if (Math.abs(c) > 1e-7 && Math.abs(d) > 1e-7) {
        const ratio = (-c / d).toFixed(4);
        return {
          consistent: false,
          contradictionType: 'IRRATIONAL_RATIO',
          reason: `Forces rational 3^(1/4) = ${ratio} (from ${formatLinearCombo(c, d)} = 0)`,
          pivotCols,
          freeCols,
          determinedVars: new Map(),
          rrefRows: [],
          formattedEquations: formatRref(mat, pivotRow, numVars, varNames),
        };
      }
      if (Math.abs(val) > 1e-7) {
        return {
          consistent: false,
          contradictionType: 'ALGEBRAIC',
          reason: `Direct linear contradiction: 0 = ${formatLinearCombo(c, d)}`,
          pivotCols,
          freeCols,
          determinedVars: new Map(),
          rrefRows: [],
          formattedEquations: formatRref(mat, pivotRow, numVars, varNames),
        };
      }
    }
  }

  // Inspect determined variables and check positivity / upper bounds
  const determinedVars = new Map();
  const rrefRows = [];

  for (let r = 0; r < pivotRow; r++) {
    const pCol = pivotCols[r];
    const c = mat[r][numVars];
    const d = mat[r][numVars + 1];
    const rowCoeffs = Array.from(mat[r].slice(0, numVars));
    rrefRows.push({ pivotCol: pCol, coeffs: rowCoeffs, c, d });

    let hasFree = false;
    let allFreeNonNegative = true;
    let allFreeNonPositive = true;
    for (const fc of freeCols) {
      const coef = mat[r][fc];
      if (Math.abs(coef) > 1e-8) {
        hasFree = true;
        // Equation: x_p + sum(coef * x_f) = rhs  =>  x_p = rhs - sum(coef * x_f)
        if (coef < -1e-8) allFreeNonNegative = false;
        if (coef > 1e-8) allFreeNonPositive = false;
      }
    }

    const rhsVal = c + d * SQ_SIDE;
    if (!hasFree) {
      determinedVars.set(pCol, { c, d, value: rhsVal });
      if (rhsVal <= minPositive) {
        return {
          consistent: false,
          contradictionType: 'NON_POSITIVE',
          reason: `Variable ${varNames[pCol]} = ${rhsVal.toFixed(4)} <= 0`,
          pivotCols,
          freeCols,
          determinedVars,
          rrefRows,
          formattedEquations: formatRref(mat, pivotRow, numVars, varNames),
        };
      }
      if (rhsVal > upperBound) {
        return {
          consistent: false,
          contradictionType: 'EXCEEDS_BOUND',
          reason: `Variable ${varNames[pCol]} = ${rhsVal.toFixed(4)} exceeds max length ${upperBound.toFixed(3)}`,
          pivotCols,
          freeCols,
          determinedVars,
          rrefRows,
          formattedEquations: formatRref(mat, pivotRow, numVars, varNames),
        };
      }
    } else if (allFreeNonNegative && rhsVal <= minPositive) {
      // x_p + sum(pos * x_f) = rhs <= 0 impossible when all variables > 0!
      return {
        consistent: false,
        contradictionType: 'NON_POSITIVE',
        reason: `Positive sum including ${varNames[pCol]} forced <= ${rhsVal.toFixed(4)}`,
        pivotCols,
        freeCols,
        determinedVars,
        rrefRows,
        formattedEquations: formatRref(mat, pivotRow, numVars, varNames),
      };
    } else if (allFreeNonPositive && rhsVal >= upperBound) {
      // x_p = rhs + sum(|coef| * x_f) > upperBound impossible when x_f > 0!
      return {
        consistent: false,
        contradictionType: 'EXCEEDS_BOUND',
        reason: `${varNames[pCol]} forced > ${rhsVal.toFixed(4)} (exceeds max bound ${upperBound.toFixed(3)})`,
        pivotCols,
        freeCols,
        determinedVars,
        rrefRows,
        formattedEquations: formatRref(mat, pivotRow, numVars, varNames),
      };
    }
  }

  return {
    consistent: true,
    contradictionType: 'NONE',
    reason: null,
    pivotCols,
    freeCols,
    determinedVars,
    rrefRows,
    formattedEquations: formatRref(mat, pivotRow, numVars, varNames),
  };
}

export function formatLinearCombo(c, d) {
  const parts = [];
  if (Math.abs(c) > 1e-7) {
    parts.push(Number.isInteger(Math.round(c * 1000) / 1000) && Math.abs(c - Math.round(c)) < 1e-6
      ? `${Math.round(c)}`
      : c.toFixed(3));
  }
  if (Math.abs(d) > 1e-7) {
    const absD = Math.abs(d);
    const coef = Math.abs(absD - 1) < 1e-6 ? '' : `${absD.toFixed(3)}·`;
    const sign = d < 0 ? (parts.length ? ' - ' : '-') : (parts.length ? ' + ' : '');
    parts.push(`${sign}${coef}s`);
  }
  return parts.length ? parts.join('') : '0';
}

function formatRref(mat, pivotRow, numVars, varNames) {
  const lines = [];
  for (let r = 0; r < pivotRow; r++) {
    const lhs = [];
    for (let j = 0; j < numVars; j++) {
      const v = mat[r][j];
      if (Math.abs(v) < 1e-7) continue;
      const absV = Math.abs(v);
      const coef = Math.abs(absV - 1) < 1e-6 ? '' : `${absV.toFixed(2)}·`;
      const sign = v < 0 ? (lhs.length ? ' - ' : '-') : (lhs.length ? ' + ' : '');
      lhs.push(`${sign}${coef}${varNames[j]}`);
    }
    const rhs = formatLinearCombo(mat[r][numVars], mat[r][numVars + 1]);
    if (lhs.length) lines.push(`${lhs.join('')} = ${rhs}`);
  }
  return lines;
}
