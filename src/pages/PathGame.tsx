/** Kungfu Math — Author: Lim Edmon · Full disclaimer: src/App.tsx */

/**
 * Latihan Jalur Hitung — node berantai + bola jawaban (slice/tap).
 * Arena mengikuti pilihan Diam / Pantul / Lewat.
 * Selesai = waktu tempuh (semakin cepat semakin baik), fixed N node.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ArenaStyle, CharacterId, InputMode } from '../lib/types';
import type { DifficultyLevel } from '../lib/levels';
import {
  getCharacterById,
  getAttackAnimSrc,
  getAttackIdleSrc,
  ATTACK_ANIM_MS,
} from '../lib/characters';
import {
  generateNumberPath,
  formatPathEdge,
  pathAnswerChoices,
  type NumberPath,
} from '../lib/pathGenerator';
import type { OperationType } from '../lib/mathGenerator';
import { t } from '../lib/i18n';
import { sfx, playMenuBgm, stopAllMusic } from '../lib/sound';
import { loadProgress } from '../lib/storage';

const LIVES = 3;

interface PathBall {
  id: string;
  value: number;
  x: number; // % 0–100
  y: number;
  vx: number;
  vy: number;
}

interface PathGameProps {
  mode: InputMode;
  characterId: CharacterId;
  level: DifficultyLevel;
  arenaStyle?: ArenaStyle;
  forceOps?: OperationType[];
  onExit: () => void;
  onFinish: (
    score: number,
    grade: string,
    meta?: {
      maxCombo: number;
      perfect: boolean;
      sprintMs?: number;
      sessionKind?: string;
    }
  ) => void;
}

function spawnBalls(
  values: number[],
  style: ArenaStyle
): PathBall[] {
  // Posisi renggang di zona bawah arena (hindari saling numpuk)
  const slots = [
    { x: 18, y: 32 },
    { x: 82, y: 28 },
    { x: 32, y: 68 },
    { x: 70, y: 72 },
  ];
  return values.slice(0, 4).map((value, i) => {
    const slot = slots[i] || { x: 20 + i * 20, y: 40 };
    let vx = 0;
    let vy = 0;
    if (style === 'agility') {
      vx = (Math.random() < 0.5 ? -1 : 1) * (10 + Math.random() * 14);
      vy = (Math.random() < 0.5 ? -1 : 1) * (10 + Math.random() * 14);
    } else if (style === 'pass') {
      const fromLeft = i % 2 === 0;
      vx = fromLeft ? 18 + Math.random() * 12 : -(18 + Math.random() * 12);
      vy = (Math.random() - 0.5) * 10;
      return {
        id: `pb-${i}-${value}-${Math.random().toString(36).slice(2, 6)}`,
        value,
        x: fromLeft ? -8 : 108,
        y: 25 + i * 18,
        vx,
        vy,
      };
    }
    return {
      id: `pb-${i}-${value}-${Math.random().toString(36).slice(2, 6)}`,
      value,
      x: slot.x,
      y: slot.y,
      vx,
      vy,
    };
  });
}

export default function PathGame({
  mode,
  characterId,
  level,
  arenaStyle = 'static',
  forceOps,
  onExit,
  onFinish,
}: PathGameProps) {
  const path: NumberPath = useMemo(
    () => generateNumberPath(level, forceOps),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [step, setStep] = useState(0);
  const [lives, setLives] = useState(LIVES);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [balls, setBalls] = useState<PathBall[]>([]);
  const [wrongFlash, setWrongFlash] = useState(false);
  const [done, setDone] = useState(false);
  const [attackOn, setAttackOn] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const startRef = useRef(Date.now());
  const finishedRef = useRef(false);
  const sliceStart = useRef<{ x: number; y: number; id: string } | null>(null);
  const arenaRef = useRef<HTMLDivElement>(null);
  const attackTimer = useRef<number | null>(null);

  const totalEdges = path.edges.length;
  const currentValue = path.values[step];
  const targetNext = path.values[step + 1];
  const edge = path.edges[step];
  const char = getCharacterById(characterId);
  const muted = loadProgress().soundMuted;
  const animSrc = getAttackAnimSrc(characterId);
  const idleSrc = getAttackIdleSrc(characterId);

  const refreshBalls = useCallback(
    (nextVal: number) => {
      const vals = pathAnswerChoices(nextVal, 4);
      setBalls(spawnBalls(vals, arenaStyle));
    },
    [arenaStyle]
  );

  useEffect(() => {
    if (totalEdges > 0) refreshBalls(path.values[1]);
  }, [path, totalEdges, refreshBalls]);

  useEffect(() => {
    stopAllMusic();
    playMenuBgm();
    startRef.current = Date.now();
    const tick = window.setInterval(() => {
      if (!finishedRef.current) setElapsedMs(Date.now() - startRef.current);
    }, 100);
    return () => window.clearInterval(tick);
  }, []);

  // Gerak bola (pantul / lewat)
  useEffect(() => {
    if (done || arenaStyle === 'static') return;
    let raf = 0;
    const loop = () => {
      setBalls((prev) =>
        prev.map((b) => {
          let { x, y, vx, vy } = b;
          x += vx * 0.016;
          y += vy * 0.016;
          if (arenaStyle === 'agility') {
            if (x < 8) {
              x = 8;
              vx = Math.abs(vx);
            }
            if (x > 92) {
              x = 92;
              vx = -Math.abs(vx);
            }
            if (y < 12) {
              y = 12;
              vy = Math.abs(vy);
            }
            if (y > 88) {
              y = 88;
              vy = -Math.abs(vy);
            }
          } else if (arenaStyle === 'pass') {
            if (x < -12 || x > 112 || y < -12 || y > 112) {
              const fromLeft = Math.random() < 0.5;
              x = fromLeft ? -8 : 108;
              y = 20 + Math.random() * 60;
              vx = fromLeft ? 18 + Math.random() * 12 : -(18 + Math.random() * 12);
              vy = (Math.random() - 0.5) * 10;
            }
          }
          return { ...b, x, y, vx, vy };
        })
      );
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [done, arenaStyle, step]);

  const playAttack = () => {
    if (!animSrc) return;
    setAttackOn(true);
    if (attackTimer.current) window.clearTimeout(attackTimer.current);
    attackTimer.current = window.setTimeout(() => setAttackOn(false), ATTACK_ANIM_MS);
  };

  const finish = useCallback(
    (finalCorrect: number, finalCombo: number, perfect: boolean, livesLeft: number) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      setDone(true);
      const ms = Date.now() - startRef.current;
      setElapsedMs(ms);
      // Skor turunan waktu: cepat = tinggi (untuk rekor angka); waktu tetap di sprintMs
      const timeScore = Math.max(0, 120000 - ms);
      const score = timeScore + finalCorrect * 50 + finalCombo * 20;
      let grade = 'C';
      if (perfect && livesLeft === LIVES && ms < totalEdges * 4000) grade = 'S';
      else if (perfect || ms < totalEdges * 5000) grade = 'A';
      else if (ms < totalEdges * 8000) grade = 'B';
      else if (finalCorrect >= totalEdges * 0.5) grade = 'C';
      else grade = 'D';
      if (!muted) {
        if (perfect) sfx.win();
        else sfx.finish();
      }
      window.setTimeout(() => {
        onFinish(score, grade, {
          maxCombo: finalCombo,
          perfect,
          sprintMs: ms,
          sessionKind: 'path',
        });
      }, 450);
    },
    [muted, onFinish, totalEdges]
  );

  const onCorrect = useCallback(() => {
    if (done || finishedRef.current) return;
    if (!muted) {
      sfx.correct();
      if (mode === 'slice') sfx.slash();
    }
    playAttack();
    const nextCombo = combo + 1;
    setCombo(nextCombo);
    setMaxCombo((m) => Math.max(m, nextCombo));
    const nextCorrect = correctCount + 1;
    setCorrectCount(nextCorrect);
    const nextStep = step + 1;
    if (nextStep >= totalEdges) {
      finish(nextCorrect, Math.max(maxCombo, nextCombo), lives === LIVES, lives);
      return;
    }
    setStep(nextStep);
    refreshBalls(path.values[nextStep + 1]);
  }, [
    done,
    muted,
    mode,
    combo,
    correctCount,
    step,
    totalEdges,
    finish,
    maxCombo,
    lives,
    path.values,
    refreshBalls,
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
        finish(correctCount, maxCombo, false, 0);
      }
      return Math.max(0, n);
    });
    refreshBalls(targetNext);
  }, [done, muted, finish, correctCount, maxCombo, targetNext, refreshBalls]);

  const hitBall = (ball: PathBall) => {
    if (done || finishedRef.current) return;
    if (ball.value === targetNext) onCorrect();
    else onWrong();
  };

  const onBallPointerDown = (e: React.PointerEvent, ball: PathBall) => {
    if (mode === 'tap') {
      hitBall(ball);
      return;
    }
    sliceStart.current = { x: e.clientX, y: e.clientY, id: ball.id };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const onBallPointerUp = (e: React.PointerEvent, ball: PathBall) => {
    if (mode !== 'slice' || !sliceStart.current || sliceStart.current.id !== ball.id) {
      return;
    }
    const dx = e.clientX - sliceStart.current.x;
    const dy = e.clientY - sliceStart.current.y;
    sliceStart.current = null;
    if (Math.hypot(dx, dy) > 22) hitBall(ball);
  };

  const progressPct =
    totalEdges > 0 ? Math.round((step / totalEdges) * 100) : 0;
  const timeSec = (elapsedMs / 1000).toFixed(1);

  // Layout node untuk garis SVG (koordinat relatif track)
  const nodeW = 48;
  const gap = 56;
  const trackW = path.values.length * gap;

  return (
    <div className={`path-game ${wrongFlash ? 'path-wrong' : ''}`}>
      <header className="path-hud game-like-hud">
        <div className="path-hud-left">
          <div className="path-char-frame">
            {animSrc && attackOn ? (
              <img
                className="path-char-img path-char-attack"
                src={animSrc}
                alt=""
                draggable={false}
              />
            ) : (
              <img
                className="path-char-img"
                src={idleSrc || char?.imageCloseSrc || char?.imageSrc || ''}
                alt=""
                draggable={false}
              />
            )}
          </div>
          <div className="path-hud-meta">
            <span className="path-hud-title">{t('sessionPath')}</span>
            <span className="path-lives" aria-label="lives">
              {'❤️'.repeat(Math.max(0, lives))}
              {'🖤'.repeat(Math.max(0, LIVES - lives))}
            </span>
          </div>
        </div>
        <div className="path-hud-center">
          <span className="path-timer">{timeSec}s</span>
          <span className="path-hud-sub">
            {step}/{totalEdges}
          </span>
        </div>
        <button type="button" className="btn-exit path-exit" onClick={onExit}>
          {t('exit')}
        </button>
      </header>

      <div className="path-progress-bar" aria-hidden>
        <div className="path-progress-fill" style={{ width: `${progressPct}%` }} />
      </div>

      {/* Jalur node + garis penghubung */}
      <div className="path-track-wrap">
        <div className="path-track" style={{ width: trackW }}>
          <svg
            className="path-lines"
            width={trackW}
            height={56}
            aria-hidden
          >
            {path.edges.map((_, i) => {
              const x1 = i * gap + nodeW / 2;
              const x2 = (i + 1) * gap + nodeW / 2;
              const doneEdge = i < step;
              const activeEdge = i === step;
              return (
                <line
                  key={i}
                  x1={x1}
                  y1={28}
                  x2={x2}
                  y2={28}
                  className={`path-line ${doneEdge ? 'done' : ''} ${activeEdge ? 'active' : ''}`}
                />
              );
            })}
          </svg>
          <div className="path-nodes-row">
            {path.values.map((v, i) => {
              const filled = i <= step;
              const isCurrent = i === step;
              const isNext = i === step + 1;
              return (
                <div
                  key={i}
                  className="path-node-col"
                  style={{ width: gap }}
                >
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
        {done && <p className="path-prompt-main">{t('pathComplete')}</p>}
      </div>

      {/* Arena bola — renggang, ikut Diam/Pantul/Lewat */}
      <div
        ref={arenaRef}
        className={`path-arena path-arena-${arenaStyle}`}
      >
        {balls.map((b) => (
          <button
            key={b.id}
            type="button"
            className="path-ball floating-number"
            style={{ left: `${b.x}%`, top: `${b.y}%` }}
            disabled={done}
            onPointerDown={(e) => onBallPointerDown(e, b)}
            onPointerUp={(e) => onBallPointerUp(e, b)}
          >
            {b.value}
          </button>
        ))}
      </div>
    </div>
  );
}
