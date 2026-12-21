/** Kungfu Math — Author: Lim Edmon · Full disclaimer: src/App.tsx */

/**
 * Generator jalur hitung berantai (Latihan Jalur).
 * Level memakai operasi yang sama dengan LEVELS (Pemula → Master).
 */

import type { DifficultyLevel } from './levels';
import { getLevelById } from './levels';
import type { OperationType } from './mathGenerator';
import { decoyDeltaFor } from './mathGenerator';

export interface PathEdge {
  op: OperationType;
  /** Angka di kanan operasi, mis. +6 → operand 6 */
  operand: number;
}

export interface NumberPath {
  /** Nilai tiap node, index 0 = start */
  values: number[];
  edges: PathEdge[];
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function applyOp(cur: number, op: OperationType, operand: number): number {
  switch (op) {
    case 'add':
      return cur + operand;
    case 'sub':
      return cur - operand;
    case 'mul':
      return cur * operand;
    case 'div':
      return Math.floor(cur / operand);
    default:
      return cur;
  }
}

function opSymbol(op: OperationType): string {
  if (op === 'add') return '+';
  if (op === 'sub') return '−';
  if (op === 'mul') return '×';
  return '÷';
}

export function formatPathEdge(edge: PathEdge): string {
  return `${opSymbol(edge.op)}${edge.operand}`;
}

/** Panjang jalur (jumlah edge) menurut level */
function pathLengthFor(diff: number): number {
  if (diff <= 1) return 8;
  if (diff <= 2) return 10;
  if (diff <= 3) return 12;
  if (diff <= 4) return 12;
  return 14;
}

/**
 * Buat satu edge valid dari current → next (hasil bilangan bulat ≥ 0, wajar untuk anak).
 */
function pickEdge(
  cur: number,
  ops: OperationType[],
  diff: number
): { edge: PathEdge; next: number } | null {
  const candidates: { edge: PathEdge; next: number }[] = [];
  const maxOperand =
    diff <= 1 ? 9 : diff <= 2 ? 12 : diff <= 3 ? 10 : diff <= 4 ? 12 : 15;

  for (const op of ops) {
    if (op === 'add') {
      for (let k = 0; k < 6; k++) {
        const operand = randomInt(1, maxOperand);
        const next = cur + operand;
        if (next <= (diff <= 2 ? 40 : diff <= 3 ? 80 : 120)) {
          candidates.push({ edge: { op, operand }, next });
        }
      }
    } else if (op === 'sub') {
      for (let k = 0; k < 6; k++) {
        const operand = randomInt(1, Math.min(maxOperand, Math.max(1, cur)));
        const next = cur - operand;
        if (next >= 0) candidates.push({ edge: { op, operand }, next });
      }
    } else if (op === 'mul') {
      const maxM = diff <= 3 ? 5 : diff <= 4 ? 8 : 9;
      for (let operand = 2; operand <= maxM; operand++) {
        const next = cur * operand;
        if (next <= (diff <= 3 ? 60 : 100) && cur >= 1) {
          candidates.push({ edge: { op, operand }, next });
        }
      }
    } else if (op === 'div') {
      // Hanya bagi habis, operand 2–9, cur cukup besar
      for (let operand = 2; operand <= 9; operand++) {
        if (cur >= operand && cur % operand === 0) {
          const next = cur / operand;
          if (next >= 1 && next <= 40) {
            candidates.push({ edge: { op, operand }, next });
          }
        }
      }
    }
  }

  if (!candidates.length) {
    // Fallback aman: + kecil
    const operand = randomInt(1, 5);
    return { edge: { op: 'add', operand }, next: cur + operand };
  }
  return candidates[randomInt(0, candidates.length - 1)];
}

/**
 * Generate jalur lengkap untuk level (+ opsi forceOps dari Home).
 */
export function generateNumberPath(
  levelId: DifficultyLevel,
  forceOps?: OperationType[]
): NumberPath {
  const cfg = getLevelById(levelId);
  const diff = cfg.difficulty;
  let ops = (forceOps?.length ? forceOps : cfg.operations).slice() as OperationType[];
  if (!ops.length) ops = ['add'];

  const len = pathLengthFor(diff);
  const start =
    diff <= 1
      ? randomInt(1, 9)
      : diff <= 2
        ? randomInt(2, 15)
        : diff <= 3
          ? randomInt(3, 20)
          : randomInt(4, 24);

  const values: number[] = [start];
  const edges: PathEdge[] = [];
  let cur = start;

  for (let i = 0; i < len; i++) {
    const picked = pickEdge(cur, ops, diff);
    if (!picked) break;
    edges.push(picked.edge);
    values.push(picked.next);
    cur = picked.next;
  }

  return { values, edges };
}

/**
 * Pilihan jawaban untuk langkah ke-i (menuju values[i+1]).
 * 1 benar + beberapa decoy.
 */
export function pathAnswerChoices(
  correct: number,
  count = 4
): number[] {
  const set = new Set<number>([correct]);
  const d = decoyDeltaFor(correct);
  let guard = 0;
  while (set.size < count && guard < 40) {
    guard++;
    const n = correct + randomInt(-d, d);
    if (n === correct) continue;
    if (n < 0) continue;
    set.add(n);
  }
  // Pastikan cukup
  let x = 0;
  while (set.size < count) {
    if (x !== correct && x >= 0) set.add(x);
    x++;
  }
  return shuffle([...set]).slice(0, count);
}
