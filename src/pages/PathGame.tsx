/** Kungfu Math — Author: Lim Edmon · Full disclaimer: src/App.tsx */

/**
 * Latihan Jalur Hitung — isi node berantai dengan slice/tap jawaban.
 * Level & operasi mengikuti pilihan di Home (sama seperti arena biasa).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CharacterId, InputMode } from '../lib/types';
import type { DifficultyLevel } from '../lib/levels';
import { getCharacterById } from '../lib/characters';
import {
  generateNumberPath,
  formatPathEdge,
  pathAnswerChoices,
  type NumberPath,
} from '../lib/pathGenerator';
import type { OperationType } from '../lib/mathGenerator';
import { t, getLang } from '../lib/i18n';
import { sfx, playMenuBgm, stopAllMusic } from '../lib/sound';
import { loadProgress } from '../lib/storage';

const LIVES = 3;

interface PathGameProps {
  mode: InputMode;
  characterId: CharacterId;
  level: DifficultyLevel;
  forceOps?: OperationType[];
  onExit: () => void;
  onFinish: (score: number, grade: string, meta?: { maxCombo: number; perfect: boolean }) => void;
}

export default function PathGame({
  mode,
  characterId,
  level,
  forceOps,
  onExit,
  onFinish,
}: PathGameProps) {
  const path: NumberPath = useMemo(
    () => generateNumberPath(level, forceOps),
    // sengaja sekali per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [step, setStep] = useState(0); // index edge yang sedang dikerjakan
  const [lives, setLives] = useState(LIVES);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [score, setScore] = useState(0);
  const [choices, setChoices] = useState<number[]>([]);
  const [wrongFlash, setWrongFlash] = useState(false);
  const [done, setDone] = useState(false);
  const sliceStart = useRef<{ x: number; y: number } | null>(null);
  const finishedRef = useRef(false);

  const totalEdges = path.edges.length;
  const currentValue = path.values[step];
  const targetNext = path.values[step + 1];
  const edge = path.edges[step];
  const char = getCharacterById(characterId);
  const muted = loadProgress().soundMuted;

  // Init choices for step 0
  useEffect(() => {
    if (totalEdges > 0) {
      setChoices(pathAnswerChoices(path.values[1]));
    }
  }, [path, totalEdges]);

  useEffect(() => {
    stopAllMusic();
    playMenuBgm();
    return () => {
      /* parent handles music on exit */
    };
  }, []);

  const finish = useCallback(
    (finalScore: number, finalCombo: number, perfect: boolean) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      setDone(true);
      let grade = 'C';
      const ratio = totalEdges > 0 ? finalScore / (totalEdges * 100) : 0;
      if (perfect && lives === LIVES) grade = 'S';
      else if (ratio >= 0.85) grade = 'A';
      else if (ratio >= 0.65) grade = 'B';
      else if (ratio >= 0.4) grade = 'C';
      else grade = 'D';
      if (!muted) {
        if (perfect) {
          sfx.win();
        } else {
          sfx.finish();
        }
      }
      window.setTimeout(() => {
        onFinish(finalScore, grade, { maxCombo: finalCombo, perfect });
      }, 400);
    },
    [onFinish, totalEdges, lives, muted]
  );

  const onCorrect = useCallback(() => {
    if (done || finishedRef.current) return;
    if (!muted) sfx.correct();
    const nextCombo = combo + 1;
    setCombo(nextCombo);
    setMaxCombo((m) => Math.max(m, nextCombo));
    const gain = 100 + Math.min(50, nextCombo * 5);
    const nextScore = score + gain;
    setScore(nextScore);

    const nextStep = step + 1;
    if (nextStep >= totalEdges) {
      finish(nextScore, Math.max(maxCombo, nextCombo), lives === LIVES);
      return;
    }
    setStep(nextStep);
    setChoices(pathAnswerChoices(path.values[nextStep + 1]));
  }, [
    done,
    muted,
    combo,
    score,
    step,
    totalEdges,
    finish,
    maxCombo,
    lives,
    path.values,
  ]);

  const onWrong = useCallback(() => {
    if (done || finishedRef.current) return;
    if (!muted) sfx.wrong();
    setCombo(0);
    setWrongFlash(true);
    window.setTimeout(() => setWrongFlash(false), 280);
    setLives((lv) => {
      const n = lv - 1;
      if (n <= 0) {
        finish(score, maxCombo, false);
      }
      return Math.max(0, n);
    });
    // regenerasi pilihan (angka sama tetap ada)
    setChoices(pathAnswerChoices(targetNext));
  }, [done, muted, finish, score, maxCombo, targetNext]);

  const pickAnswer = (n: number) => {
    if (done || finishedRef.current) return;
    if (n === targetNext) onCorrect();
    else onWrong();
  };

  // Slice: geser lewat chip
  const onPointerDown = (e: React.PointerEvent, n: number) => {
    if (mode !== 'slice') return;
    sliceStart.current = { x: e.clientX, y: e.clientY };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerUp = (e: React.PointerEvent, n: number) => {
    if (mode !== 'slice' || !sliceStart.current) {
      if (mode === 'tap') pickAnswer(n);
      return;
    }
    const dx = e.clientX - sliceStart.current.x;
    const dy = e.clientY - sliceStart.current.y;
    sliceStart.current = null;
    if (Math.hypot(dx, dy) > 24) pickAnswer(n);
  };

  const progressPct =
    totalEdges > 0 ? Math.round((step / totalEdges) * 100) : 0;

  return (
    <div className={`path-game ${wrongFlash ? 'path-wrong' : ''}`}>
      <header className="path-hud">
        <button type="button" className="btn-exit path-exit" onClick={onExit}>
          {t('exit')}
        </button>
        <div className="path-hud-mid">
          <span className="path-hud-title">{t('sessionPath')}</span>
          <span className="path-hud-sub">
            {step}/{totalEdges} · {t('score')} {score}
          </span>
        </div>
        <div className="path-hud-right">
          <span className="path-lives" aria-label="lives">
            {'❤️'.repeat(Math.max(0, lives))}
            {'🖤'.repeat(Math.max(0, LIVES - lives))}
          </span>
          {char && (
            <img
              className="path-avatar"
              src={char.imageCloseSrc || char.imageSrc}
              alt=""
              width={36}
              height={36}
            />
          )}
        </div>
      </header>

      <div className="path-progress-bar" aria-hidden>
        <div className="path-progress-fill" style={{ width: `${progressPct}%` }} />
      </div>

      <div className="path-track-wrap">
        <div className="path-track">
          {path.values.map((v, i) => {
            const filled = i <= step;
            const isCurrent = i === step;
            const isNext = i === step + 1;
            return (
              <div key={i} className="path-node-col">
                {i > 0 && (
                  <span
                    className={`path-edge-label ${
                      i - 1 < step ? 'done' : i - 1 === step ? 'active' : ''
                    }`}
                  >
                    {formatPathEdge(path.edges[i - 1])}
                  </span>
                )}
                <div
                  className={`path-node ${filled ? 'filled' : ''} ${
                    isCurrent ? 'current' : ''
                  } ${isNext ? 'next' : ''}`}
                >
                  {filled || i === 0 ? v : isNext ? '?' : ''}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="path-prompt">
        {!done && edge && (
          <>
            <p className="path-prompt-main">
              {currentValue} {formatPathEdge(edge)} = ?
            </p>
            <p className="path-prompt-hint">
              {mode === 'slice' ? t('pathSwipeHint') : t('pathTapHint')}
            </p>
          </>
        )}
        {done && (
          <p className="path-prompt-main">{t('pathComplete')}</p>
        )}
      </div>

      <div className="path-choices" role="group">
        {choices.map((n) => (
          <button
            key={`${step}-${n}`}
            type="button"
            className="path-choice"
            disabled={done}
            onClick={() => {
              if (mode === 'tap') pickAnswer(n);
            }}
            onPointerDown={(e) => onPointerDown(e, n)}
            onPointerUp={(e) => onPointerUp(e, n)}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}
