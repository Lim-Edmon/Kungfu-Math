/** Kungfu Math — Author: Lim Edmon · Full disclaimer: src/App.tsx */

import type {
  ArenaStyle,
  CharacterId,
  DisplayMode,
  InputMode,
  PlayerProgress,
  ScoreRecord,
} from './types';
import { DEFAULT_PROGRESS } from './types';
import { getLang, t } from './i18n';
import {
  ADVENTURE_CITIES,
  isSecretCityId,
  withSecretCitiesIfEligible,
  getEffectiveTargetScore,
  setHalfTargetsActive,
  isHalfTargetsActive,
  type AdventurePathMode,
} from './adventure';
import { applySeasonCheatText, parseSeasonForceText, setSeasonForce } from './season';

import { BADGE_DEFS } from './badges';
import { getIsOnline } from './offline';

const STORAGE_KEY = 'kungfu-math-progress';
const CODE_PREFIX = 'KM1.';
/** Format export: KM1.<base64>.<checksum> — checksum menahan edit kasual (bukan kriptografi). */
const MAX_SCORE = 999_999;
const MAX_GAMES = 1_000_000;

/** FNV-1a 32-bit → base36 (ringan, cukup anti-edit kasual di client) */
function progressChecksum(body: string): string {
  let h = 2166136261;
  for (let i = 0; i < body.length; i++) {
    h ^= body.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/** Pisahkan body base64 + checksum opsional (format baru) dari string setelah KM1. */
function splitProgressPayload(rawNoPrefix: string): {
  body: string;
  sum: string | null;
} {
  const s = (rawNoPrefix || '').replace(/\s+/g, '');
  const lastDot = s.lastIndexOf('.');
  if (lastDot > 0 && lastDot < s.length - 1) {
    const maybeSum = s.slice(lastDot + 1);
    const body = s.slice(0, lastDot);
    if (
      /^[a-z0-9]{3,12}$/i.test(maybeSum) &&
      /^[A-Za-z0-9+/=]+$/.test(body) &&
      body.length >= 8
    ) {
      return { body, sum: maybeSum.toLowerCase() };
    }
  }
  return { body: s, sum: null };
}

const LEVEL_IDS = new Set(['pemula', 'dasar', 'menengah', 'mahir', 'master']);
const CHAR_IDS = new Set([
  'hong-yi',
  'ming-zhe',
  'yu-jin',
  'an-ning',
  'zhi-xing',
  'yo-rin',
]);
const MODES = new Set<InputMode>(['slice', 'tap']);
const ARENAS = new Set<ArenaStyle>(['static', 'agility', 'pass']);
const DISPLAYS = new Set<DisplayMode>(['siang', 'malam', 'nyaman']);
const LANGS = new Set(['id', 'en']);

function finiteNonNeg(n: unknown, max: number): number | null {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return null;
  return Math.min(Math.floor(n), max);
}

/** Normalisasi + whitelist — untrusted JSON (import / localStorage rusak) */
function parseScoreRecord(v: unknown): ScoreRecord | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const score = finiteNonNeg(o.score, MAX_SCORE);
  if (score === null) return null;
  const by = typeof o.by === 'string' ? o.by.slice(0, 24) : '';
  const at = typeof o.at === 'string' ? o.at.slice(0, 40) : '';
  const inputMode =
    typeof o.inputMode === 'string' && MODES.has(o.inputMode as InputMode)
      ? (o.inputMode as InputMode)
      : 'slice';
  const arena =
    typeof o.arena === 'string' && ARENAS.has(o.arena as ArenaStyle)
      ? (o.arena as ArenaStyle)
      : 'static';
  const rec: ScoreRecord = { score, by, at, inputMode, arena };
  if (typeof o.levelId === 'string' && LEVEL_IDS.has(o.levelId)) {
    rec.levelId = o.levelId;
  }
  if (typeof o.tempoId === 'string' && o.tempoId.length < 24) {
    rec.tempoId = o.tempoId;
  }
  if (o.pathMode === 'anak' || o.pathMode === 'pendekar') {
    rec.pathMode = o.pathMode;
  }
  return rec;
}

export function normalizeProgress(raw: unknown): PlayerProgress {
  const base: PlayerProgress = {
    ...DEFAULT_PROGRESS,
    highScores: { ...DEFAULT_PROGRESS.highScores },
    highScoreRecords: {},
    sprintBestMs: {},
    sprintBestMeta: {},
    adventureHighScores: {},
    adventureScoreRecords: {},
    adventureHighScoresAnak: {},
    adventureScoreRecordsAnak: {},
    adventurePathMode: 'pendekar',
    adventurePathAnakAcked: false,
  };
  if (!raw || typeof raw !== 'object') return base;

  const p = raw as Record<string, unknown>;
  const next: PlayerProgress = { ...base };

  if (typeof p.playerName === 'string') {
    next.playerName = p.playerName.slice(0, 16);
  }

  if (typeof p.preferredMode === 'string' && MODES.has(p.preferredMode as InputMode)) {
    next.preferredMode = p.preferredMode as InputMode;
  }
  if (typeof p.preferredArena === 'string' && ARENAS.has(p.preferredArena as ArenaStyle)) {
    next.preferredArena = p.preferredArena as ArenaStyle;
  }
  if (typeof p.preferredCharacter === 'string' && CHAR_IDS.has(p.preferredCharacter)) {
    next.preferredCharacter = p.preferredCharacter as CharacterId;
  }
  if (typeof p.preferredLevel === 'string' && LEVEL_IDS.has(p.preferredLevel)) {
    next.preferredLevel = p.preferredLevel as PlayerProgress['preferredLevel'];
  }
  if (typeof p.preferredAdventureDiff === 'string' && p.preferredAdventureDiff.length < 24) {
    next.preferredAdventureDiff = p.preferredAdventureDiff;
  }
  if (typeof p.displayMode === 'string' && DISPLAYS.has(p.displayMode as DisplayMode)) {
    next.displayMode = p.displayMode as DisplayMode;
  }
  if (typeof p.language === 'string' && LANGS.has(p.language)) {
    next.language = p.language as 'id' | 'en';
  }
  if (typeof p.languageChosen === 'boolean') {
    next.languageChosen = p.languageChosen;
  }
  if (typeof p.soundMuted === 'boolean') next.soundMuted = p.soundMuted;
  if (typeof p.tutorialSeen === 'boolean') next.tutorialSeen = p.tutorialSeen;
  // Onboarding journey
  const phases = new Set(['intro', 'static', 'bounce', 'pass', 'done']);
  if (typeof p.onboardingPhase === 'string' && phases.has(p.onboardingPhase)) {
    next.onboardingPhase = p.onboardingPhase as PlayerProgress['onboardingPhase'];
  } else {
    // Migrasi: sudah pernah main → anggap selesai journey
    const played =
      (typeof p.totalGamesPlayed === 'number' && p.totalGamesPlayed > 0) ||
      (p.highScores && Object.keys(p.highScores as object).length > 0) ||
      (Array.isArray(p.adventureUnlocked) && p.adventureUnlocked.length > 1) ||
      p.tutorialSeen === true;
    next.onboardingPhase = played ? 'done' : 'intro';
  }
  if (typeof p.onboardingRedoOfferSeen === 'boolean') {
    next.onboardingRedoOfferSeen = p.onboardingRedoOfferSeen;
  }
  if (typeof p.onboardingRelaxed === 'boolean') {
    next.onboardingRelaxed = p.onboardingRelaxed;
  } else if (next.onboardingPhase === 'done') {
    next.onboardingRelaxed = true;
  } else {
    // Migrasi: pernah main → jangan kunci mode
    const played =
      (typeof p.totalGamesPlayed === 'number' && p.totalGamesPlayed > 0) ||
      (p.highScores && Object.keys(p.highScores as object).length > 0) ||
      (Array.isArray(p.adventureUnlocked) && (p.adventureUnlocked as string[]).length > 1);
    if (played) next.onboardingRelaxed = true;
  }

  if (p.practiceOpsMode === 'random' || p.practiceOpsMode === 'focus') {
    next.practiceOpsMode = p.practiceOpsMode;
  }
  if (Array.isArray(p.focusOps)) {
    const allowed = new Set(['add', 'sub', 'mul', 'div']);
    next.focusOps = p.focusOps.filter((x): x is 'add' | 'sub' | 'mul' | 'div' =>
      typeof x === 'string' && allowed.has(x)
    ).slice(0, 4);
    if (next.focusOps.length === 0) next.focusOps = ['add'];
  }
  if (typeof p.dailyStreak === 'number' && Number.isFinite(p.dailyStreak)) {
    next.dailyStreak = Math.max(0, Math.min(999, Math.floor(p.dailyStreak)));
  }
  if (typeof p.lastPlayDate === 'string') {
    next.lastPlayDate = p.lastPlayDate.slice(0, 16);
  }
  if (typeof p.maxComboPractice === 'number' && Number.isFinite(p.maxComboPractice)) {
    next.maxComboPractice = Math.max(0, Math.min(999, Math.floor(p.maxComboPractice)));
  }
  if (typeof p.maxComboAdventure === 'number' && Number.isFinite(p.maxComboAdventure)) {
    next.maxComboAdventure = Math.max(0, Math.min(999, Math.floor(p.maxComboAdventure)));
  }
  if (p.sprintBestMs && typeof p.sprintBestMs === 'object') {
    const sm: Record<string, number> = { ...(next.sprintBestMs || {}) };
    for (const [k, v] of Object.entries(p.sprintBestMs as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) sm[k] = Math.min(3_600_000, Math.floor(v));
    }
    next.sprintBestMs = sm;
  }
  if (p.sprintBestMeta && typeof p.sprintBestMeta === 'object') {
    const meta: Record<string, string> = { ...(next.sprintBestMeta || {}) };
    for (const [k, v] of Object.entries(p.sprintBestMeta as Record<string, unknown>)) {
      if (typeof v === 'string' && v.length > 0 && v.length < 80) meta[k] = v;
    }
    next.sprintBestMeta = meta;
  }

  if (typeof p.perfectCityStreak === 'number' && Number.isFinite(p.perfectCityStreak)) {
    next.perfectCityStreak = Math.max(0, Math.min(99, Math.floor(p.perfectCityStreak)));
  }
  if (Array.isArray(p.storyFirsts)) {
    next.storyFirsts = (p.storyFirsts as unknown[])
      .filter((x): x is string => typeof x === 'string')
      .slice(0, 80);
  }
  if (Array.isArray(p.badges)) {
    next.badges = p.badges
      .filter((x): x is string => typeof x === 'string')
      .filter((id) => id !== 'region_sea')
      .slice(0, 40);
  }
  if (typeof (p as { secretDiscoverShown?: unknown }).secretDiscoverShown === 'boolean') {
    next.secretDiscoverShown = (p as { secretDiscoverShown: boolean }).secretDiscoverShown;
  }

  // Jalur Anak/Pendekar — rekor lama = Pendekar; default pendekar
  {
    const pm = (p as { adventurePathMode?: string }).adventurePathMode;
    next.adventurePathMode =
      pm === 'anak' || pm === 'pendekar' ? pm : 'pendekar';
    if (typeof (p as { adventurePathAnakAcked?: unknown }).adventurePathAnakAcked === 'boolean') {
      next.adventurePathAnakAcked = !!(p as { adventurePathAnakAcked: boolean })
        .adventurePathAnakAcked;
    }
  }
  if (
    (p as { adventureHighScoresAnak?: unknown }).adventureHighScoresAnak &&
    typeof (p as { adventureHighScoresAnak: unknown }).adventureHighScoresAnak ===
      'object'
  ) {
    const ahs: Record<string, number> = {};
    for (const [k, v] of Object.entries(
      (p as { adventureHighScoresAnak: Record<string, unknown> })
        .adventureHighScoresAnak
    )) {
      const n = finiteNonNeg(v, MAX_SCORE);
      if (n !== null) ahs[k] = n;
    }
    next.adventureHighScoresAnak = ahs;
  } else {
    next.adventureHighScoresAnak = next.adventureHighScoresAnak || {};
  }
  if (
    (p as { adventureScoreRecordsAnak?: unknown }).adventureScoreRecordsAnak &&
    typeof (p as { adventureScoreRecordsAnak: unknown })
      .adventureScoreRecordsAnak === 'object'
  ) {
    const asr: Record<string, ScoreRecord> = {};
    for (const [k, v] of Object.entries(
      (p as { adventureScoreRecordsAnak: Record<string, unknown> })
        .adventureScoreRecordsAnak
    )) {
      const rec = parseScoreRecord(v);
      if (rec) asr[k] = rec;
    }
    next.adventureScoreRecordsAnak = asr;
  } else {
    next.adventureScoreRecordsAnak = next.adventureScoreRecordsAnak || {};
  }

  // Sinkron dengan ADVENTURE_CITIES — jangan hardcode (supaya kota baru tidak terhapus saat load/import)
  const VALID_CITIES = new Set(ADVENTURE_CITIES.map((c) => c.id));

  if (typeof p.adventureCityId === 'string' && VALID_CITIES.has(p.adventureCityId)) {
    next.adventureCityId = p.adventureCityId;
  } else {
    next.adventureCityId = 'jakarta';
  }

  if (Array.isArray(p.adventureUnlocked)) {
    next.adventureUnlocked = p.adventureUnlocked
      .filter((x): x is string => typeof x === 'string' && VALID_CITIES.has(x))
      .slice(0, Math.max(200, ADVENTURE_CITIES.length + 5));
  }
  // Jakarta SELALU terbuka dari awal (progress lama / import tanpa jakarta)
  if (!next.adventureUnlocked.includes('jakarta')) {
    next.adventureUnlocked = ['jakarta', ...next.adventureUnlocked];
  }
  if (next.adventureUnlocked.length === 0) {
    next.adventureUnlocked = ['jakarta'];
  }
  next.adventureUnlocked = withSecretCitiesIfEligible(
    next.adventureUnlocked,
    next.adventureHighScores
  );
  if (p.adventureHighScores && typeof p.adventureHighScores === 'object') {
    const ahs: Record<string, number> = {};
    for (const [k, v] of Object.entries(p.adventureHighScores as Record<string, unknown>)) {
      if (!VALID_CITIES.has(k)) continue;
      const n = finiteNonNeg(v, MAX_SCORE);
      if (n !== null) ahs[k] = n;
    }
    next.adventureHighScores = ahs;
  }

  if (p.adventureScoreRecords && typeof p.adventureScoreRecords === 'object') {
    const asr: Record<string, ScoreRecord> = {};
    for (const [k, v] of Object.entries(
      p.adventureScoreRecords as Record<string, unknown>
    )) {
      if (!VALID_CITIES.has(k)) continue;
      const rec = parseScoreRecord(v);
      if (rec) {
        asr[k] = rec;
        // sinkron angka jika belum / lebih rendah
        if ((next.adventureHighScores[k] ?? 0) < rec.score) {
          next.adventureHighScores[k] = rec.score;
        }
      }
    }
    next.adventureScoreRecords = asr;
  }

  /**
   * Jalur kota diubah. Progress lama bisa loncat gap.
   * Unlocked: skor gabungan tembus target Anak ATAU Pendekar, atau sudah terbuka.
   */
  {
    const oldSet = new Set(next.adventureUnlocked || ['jakarta']);
    // Gabungkan sisa map Anak lama ke rekor utama (sekali migrasi)
    const hs = { ...(next.adventureHighScores || {}) };
    const hsA = next.adventureHighScoresAnak || {};
    for (const [k, v] of Object.entries(hsA)) {
      if (typeof v === 'number' && v > (hs[k] ?? 0)) hs[k] = v;
    }
    next.adventureHighScores = hs;
    const contiguous: string[] = [];
    for (const c of ADVENTURE_CITIES) {
      if (isSecretCityId(c.id)) continue;
      const sc = hs[c.id] ?? 0;
      const cleared =
        sc >= getEffectiveTargetScore(c, 'pendekar') ||
        sc >= getEffectiveTargetScore(c, 'anak');
      const wasOpen = oldSet.has(c.id);
      if (c.id === 'jakarta' || cleared || wasOpen) {
        contiguous.push(c.id);
        continue;
      }
      break;
    }
    if (!contiguous.includes('jakarta')) contiguous.unshift('jakarta');
    let unlocked = withSecretCitiesIfEligible(contiguous, hs, 'pendekar');
    unlocked = withSecretCitiesIfEligible(unlocked, hs, 'anak');
    next.adventureUnlocked = unlocked;
    if (!next.adventureUnlocked.includes(next.adventureCityId)) {
      const nonSecret = next.adventureUnlocked.filter((id) => !isSecretCityId(id));
      next.adventureCityId = nonSecret[nonSecret.length - 1] || 'jakarta';
    }
  }

  // isSubscribed: fase test — terima boolean, JANGAN dipakai sebagai kontrol bayar
  if (typeof p.isSubscribed === 'boolean') next.isSubscribed = p.isSubscribed;

  const games = finiteNonNeg(p.totalGamesPlayed, MAX_GAMES);
  if (games !== null) next.totalGamesPlayed = games;

  if (p.highScores && typeof p.highScores === 'object') {
    const hs: Record<string, number> = { ...base.highScores };
    for (const [k, v] of Object.entries(p.highScores as Record<string, unknown>)) {
      if (!LEVEL_IDS.has(k)) continue;
      const s = finiteNonNeg(v, MAX_SCORE);
      if (s !== null) hs[k] = s;
    }
    next.highScores = hs;
  }

  if (p.highScoreRecords && typeof p.highScoreRecords === 'object') {
    const hsr: Record<string, ScoreRecord> = {};
    for (const [k, v] of Object.entries(
      p.highScoreRecords as Record<string, unknown>
    )) {
      if (!LEVEL_IDS.has(k)) continue;
      const rec = parseScoreRecord(v);
      if (rec) {
        hsr[k] = { ...rec, levelId: k };
        if ((next.highScores[k] ?? 0) < rec.score) {
          next.highScores[k] = rec.score;
        }
      }
    }
    next.highScoreRecords = hsr;
  }

  if (Array.isArray(p.unlockedStages)) {
    next.unlockedStages = p.unlockedStages
      .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
      .map((n) => Math.floor(n))
      .slice(0, 20);
    if (next.unlockedStages.length === 0) {
      next.unlockedStages = [...DEFAULT_PROGRESS.unlockedStages];
    }
  }

  return next;
}

export function loadProgress(): PlayerProgress {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROGRESS, highScores: {} };
    return normalizeProgress(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PROGRESS, highScores: {} };
  }
}

export function saveProgress(progress: PlayerProgress): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeProgress(progress)));
  } catch (err) {
    console.warn('Gagal menyimpan progress:', err);
  }
}


/** Hapus semua progress di perangkat ini — mulai dari nol (simpan preferensi bahasa jika diminta). */
export function clearAllGameData(keepLanguage = true): PlayerProgress {
  const prev = loadProgress();
  const next: PlayerProgress = {
    ...DEFAULT_PROGRESS,
    highScores: {},
    highScoreRecords: {},
    unlockedStages: [...DEFAULT_PROGRESS.unlockedStages],
    adventureUnlocked: ['jakarta'],
    adventureHighScores: {},
    adventureScoreRecords: {},
    adventureCityId: 'jakarta',
    preferredCharacter: 'yu-jin',
    preferredLevel: 'pemula',
    preferredMode: 'slice',
    preferredArena: 'static',
    playerName: '',
    totalGamesPlayed: 0,
    language: keepLanguage ? (prev.language || 'id') : 'id',
    languageChosen: keepLanguage ? !!prev.languageChosen : false,
    soundMuted: prev.soundMuted ?? false,
    displayMode: prev.displayMode || 'siang',
  };
  saveProgress(next);
  return next;
}

export function updateProgress(partial: Partial<PlayerProgress>): PlayerProgress {
  const next = normalizeProgress({ ...loadProgress(), ...partial });
  saveProgress(next);
  return next;
}

/**
 * Export = snapshot progress SAAT INI.
 * Kode berubah setiap kali progress berubah (bukan PIN tetap).
 */

/**
 * Ambil payload KM1 dari teks apa pun (pesan WA, instruksi, spasi, baris baru).
 * Menerima juga kode murni tanpa teks pembungkus.
 */
export function extractProgressCode(text: string): string | null {
  const s = (text || '').trim();
  if (!s) return null;

  const tryBody = (payload: string): string | null => {
    const compact = payload.replace(/\s+/g, '');
    if (compact.length < 8) return null;
    const { body: fullBody, sum } = splitProgressPayload(compact);

    // Coba dari panjang penuh turun sampai JSON valid (teks nempel / WA)
    for (let len = fullBody.length; len >= 8; len--) {
      let slice = fullBody.slice(0, len);
      const mod = slice.length % 4;
      if (mod) slice = slice + '='.repeat(4 - mod);
      try {
        const json = decodeURIComponent(escape(atob(slice)));
        if (!json.startsWith('{')) continue;
        JSON.parse(json);
        // Kembalikan payload resmi: body + checksum jika ada & cocok di ujung
        const used = fullBody.slice(0, len);
        if (sum && len === fullBody.length) {
          return CODE_PREFIX + used + '.' + sum;
        }
        return CODE_PREFIX + used;
      } catch {
        /* shorter */
      }
    }
    return null;
  };

  // Prioritas: baris berisi KM1. (format share WA)
  for (const line of s.split(/\r?\n/)) {
    const idx = line.toLowerCase().indexOf('km1.');
    if (idx < 0) continue;
    const got = tryBody(line.slice(idx + 4));
    if (got) return got;
  }

  // Fallback: di mana pun dalam teks
  const allIdx = s.toLowerCase().indexOf('km1.');
  if (allIdx >= 0) {
    const got = tryBody(s.slice(allIdx + 4));
    if (got) return got;
  }

  const compact = s.replace(/\s+/g, '');
  if (compact.toLowerCase().startsWith('km1.')) {
    const got = tryBody(compact.slice(4));
    if (got) return got;
  }
  if (/^[A-Za-z0-9+/=.]{20,}$/.test(compact) && compact.includes('eyJ')) {
    return tryBody(compact);
  }
  return null;
}

export function exportProgress(): string {
  const json = JSON.stringify(loadProgress());
  const body = btoa(unescape(encodeURIComponent(json)));
  const sum = progressChecksum(body);
  return CODE_PREFIX + body + '.' + sum;
}

/**
 * Link progres yang bisa dibuka di domain mana pun.
 * Format: https://…/?km=KM1.…
 * Penerima: auto-import sekali, lalu query dibersihkan.
 */
export function buildProgressShareUrl(code?: string): string {
  const payload = (code || exportProgress()).trim();
  let origin = 'https://kungfu-math.vercel.app';
  try {
    if (typeof window !== 'undefined' && window.location?.origin) {
      origin = window.location.origin;
    }
  } catch {
    /* ignore */
  }
  const path =
    typeof window !== 'undefined' && window.location?.pathname
      ? window.location.pathname
      : '/';
  const base = (origin + path).replace(/\/?$/, '/');
  return `${base}?km=${encodeURIComponent(payload)}`;
}

/**
 * Baca ?km= / ?progress= / ?import= dari URL → import progres → hapus query.
 * Return true jika import berhasil.
 */
export function tryImportProgressFromUrl(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const q = new URLSearchParams(window.location.search);
    const raw = q.get('km') || q.get('progress') || q.get('import');
    if (!raw || !raw.trim()) return false;
    const ok = importProgress(raw.trim());
    // Bersihkan query agar refresh tidak import ulang
    q.delete('km');
    q.delete('progress');
    q.delete('import');
    const rest = q.toString();
    const path = window.location.pathname || '/';
    const next = rest ? `${path}?${rest}` : path;
    window.history.replaceState({}, '', next + window.location.hash);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Cheat / dev unlock (bukan progress transfer).
 * Ketik di "Masukkan Kode Progress".
 *
 * Buka akses uji (semua kota + lencana, rekor tidak diisi):
 *   edmon halim the great | unlock all | buka semua
 * Mode uji main (URL, tanpa ubah progress permanen):
 *   ?playdebug=1  atau  ?debug=1
 *   (HP: tempel di address bar browser / PWA)
 *
 * Kunci lagi (hanya cabut akses cheat; progress main tetap):
 *   normal | kembali | default | lock all | kunci semua
 *
 * Snapshot disimpan terpisah di localStorage (bukan di kode export),
 * supaya HP keluarga tidak ikut terpengaruh.
 */
function normalizeCheatKey(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

const DEV_UNLOCK_KEYS = new Set([
  'edmonhalimthegreat',
  'edmonhalim',
  'unlockall',
  'bukasemua',
  'opensesame',
]);

const DEV_LOCK_KEYS = new Set([
  'normal',
  'kembali',
  'default',
  'lockall',
  'kuncisemua',
  'lock',
  'resetakses',
  'seasonoff',
  'seasonnormal',
]);

/** Target kota ×½ (bantu anak lolos) — session saja */
const HALF_TARGET_KEYS = new Set(['half', 'setengah', 'targethalf', 'halftarget']);

const DEV_SNAP_KEY = 'kungfu-math-dev-snap';

type DevSnap = {
  adventureUnlocked: string[];
  badges: string[];
};

function readDevSnap(): DevSnap | null {
  try {
    const raw = localStorage.getItem(DEV_SNAP_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<DevSnap>;
    if (!Array.isArray(o.adventureUnlocked) || !Array.isArray(o.badges)) return null;
    return {
      adventureUnlocked: o.adventureUnlocked.filter((x) => typeof x === 'string'),
      badges: o.badges.filter((x) => typeof x === 'string' && x !== 'region_sea'),
    };
  } catch {
    return null;
  }
}

function writeDevSnap(snap: DevSnap | null): void {
  try {
    if (!snap) localStorage.removeItem(DEV_SNAP_KEY);
    else localStorage.setItem(DEV_SNAP_KEY, JSON.stringify(snap));
  } catch {
    /* ignore */
  }
}

/** Hitung kota terbuka dari skor/lolos nyata (tanpa cheat). */
function computeUnlockedFromScores(prog: PlayerProgress): string[] {
  const unlocked: string[] = ['jakarta'];
  const hs = prog.adventureHighScores || {};
  for (let i = 0; i < ADVENTURE_CITIES.length - 1; i++) {
    const c = ADVENTURE_CITIES[i];
    const next = ADVENTURE_CITIES[i + 1];
    if (isSecretCityId(c.id) || isSecretCityId(next.id)) break;
    // Lolos jika tembus target Anak ATAU Pendekar (rekor digabung)
    const cleared =
      (hs[c.id] ?? 0) >= getEffectiveTargetScore(c, 'pendekar') ||
      (hs[c.id] ?? 0) >= getEffectiveTargetScore(c, 'anak');
    if (cleared) {
      unlocked.push(next.id);
    } else {
      break;
    }
  }
  let out = withSecretCitiesIfEligible(Array.from(new Set(unlocked)), hs, 'pendekar');
  out = withSecretCitiesIfEligible(out, hs, 'anak');
  return out;
}

/** Skor rekor petualangan (satu map gabungan Anak+Pendekar) */
export function getPathHighScores(
  prog: PlayerProgress,
  _mode?: AdventurePathMode
): Record<string, number> {
  return prog.adventureHighScores || {};
}

export function getActivePathMode(prog?: PlayerProgress): AdventurePathMode {
  return (prog || loadProgress()).adventurePathMode === 'anak'
    ? 'anak'
    : 'pendekar';
}

export function isSeasonCheatCode(encoded: string): boolean {
  return parseSeasonForceText(encoded || '') !== null;
}

export function isDevUnlockCode(encoded: string): boolean {
  return DEV_UNLOCK_KEYS.has(normalizeCheatKey(encoded || ''));
}

export function isDevLockCode(encoded: string): boolean {
  return DEV_LOCK_KEYS.has(normalizeCheatKey(encoded || ''));
}

export function isHalfTargetCode(encoded: string): boolean {
  return HALF_TARGET_KEYS.has(normalizeCheatKey(encoded || ''));
}

/** True jika ada cheat sesi aktif (half / unlock snap / playdebug / season force). */
export function clearAllSessionCheats(): void {
  setHalfTargetsActive(false);
  try {
    sessionStorage.removeItem('kungfu-math-playdebug');
  } catch {
    /* ignore */
  }
  try {
    setSeasonForce(null);
  } catch {
    /* ignore */
  }
}

/** Buka akses uji: semua kota + semua lencana. Simpan snapshot dulu. */
export function applyDevUnlockAccess(): void {
  const prog = loadProgress();
  // Snapshot hanya sekali — jangan overwrite jika sudah unlock
  if (!readDevSnap()) {
    writeDevSnap({
      adventureUnlocked: [...(prog.adventureUnlocked?.length ? prog.adventureUnlocked : ['jakarta'])],
      badges: [...(prog.badges || [])],
    });
  }
  const allCities = ADVENTURE_CITIES.map((c) => c.id);
  const allBadges = BADGE_DEFS.map((b) => b.id);
  try {
    sessionStorage.setItem('kungfu-math-playdebug', '1');
  } catch {
    /* ignore */
  }
  saveProgress(
    normalizeProgress({
      ...prog,
      adventureUnlocked: allCities,
      badges: Array.from(new Set([...(prog.badges || []), ...allBadges])),
    })
  );
}

/**
 * Cabut akses cheat: kembalikan kota + lencana ke snapshot.
 * Jika tidak ada snapshot → hitung ulang dari skor lolos.
 * Rekor / skor tidak disentuh.
 */
export function isDevUnlockActive(): boolean {
  return readDevSnap() != null;
}

export function applyDevLockAccess(): void {
  // NORMAL = matikan SEMUA cheat sesi (half, playdebug, season force) + cabut unlock
  clearAllSessionCheats();
  setSeasonForce(null);
  const prog = loadProgress();
  const snap = readDevSnap();
  let unlocked: string[];
  let badges: string[];
  if (snap) {
    unlocked = snap.adventureUnlocked.length ? snap.adventureUnlocked : ['jakarta'];
    badges = snap.badges || [];
    writeDevSnap(null);
  } else {
    // Tidak pernah unlock lewat cheat di perangkat ini — tetap jaga yang dari skor
    const fromScores = computeUnlockedFromScores(prog);
    const current = prog.adventureUnlocked || ['jakarta'];
    // Ambil irisan: yang ada di current DAN (dari skor ATAU jakarta)
    // Lebih aman: pakai fromScores saja + pastikan jakarta
    unlocked = fromScores;
    // Lencana: biarkan yang sudah ada (tanpa snapshot tidak bisa bedakan cheat badge)
    badges = prog.badges || [];
  }
  if (!unlocked.includes('jakarta')) unlocked = ['jakarta', ...unlocked];
  // Kota aktif harus tetap yang terbuka
  let cityId = prog.adventureCityId || 'jakarta';
  if (!unlocked.includes(cityId)) cityId = unlocked[unlocked.length - 1] || 'jakarta';
  saveProgress(
    normalizeProgress({
      ...prog,
      adventureUnlocked: unlocked,
      badges,
      adventureCityId: cityId,
    })
  );
}

export function importProgress(encoded: string): boolean {
  const trimmed = (encoded || '').trim();
  if (!trimmed) return false;

  // Cheat musim dulu (boleh offline — hanya overlay UI)
  if (parseSeasonForceText(trimmed) !== null) {
    applySeasonCheatText(trimmed);
    return true;
  }

  // Cheat dulu (teks pendek), baru payload KM1 dari pesan panjang
  const key = normalizeCheatKey(trimmed);

  // HALF: target semua kota ×½ (session; ikut hilang saat tutup app)
  if (HALF_TARGET_KEYS.has(key)) {
    if (!getIsOnline()) return false;
    setHalfTargetsActive(true);
    return true;
  }

  if (DEV_UNLOCK_KEYS.has(key) || DEV_LOCK_KEYS.has(key)) {
    // Cheat hanya saat online — penghalang kasual (bukan kriptografi).
    // Tanpa backend, string tetap bisa ditemukan di bundle; ini hanya menolak offline.
    if (!getIsOnline()) return false;
    if (DEV_UNLOCK_KEYS.has(key)) {
      applyDevUnlockAccess();
      return true;
    }
    applyDevLockAccess();
    return true;
  }

  try {
    const extracted = extractProgressCode(trimmed);
    if (!extracted) return false;
    let raw = extracted.replace(/\s+/g, '');
    if (raw.toUpperCase().startsWith('KM1.')) raw = raw.slice(4);
    const { body, sum } = splitProgressPayload(raw);
    // Format baru: checksum wajib cocok. Format lama (tanpa titik checksum) tetap diterima.
    if (sum && progressChecksum(body) !== sum) return false;
    const json = decodeURIComponent(escape(atob(body)));
    const parsed = JSON.parse(json);
    const merged = normalizeProgress(parsed);
    saveProgress(merged);
    return true;
  } catch {
    return false;
  }
}

export type RecordMeta = {
  playerName?: string;
  inputMode?: InputMode;
  arena?: ArenaStyle;
  tempoId?: string;
};

const CHAR_DISPLAY_NAMES: Record<string, string> = {
  'yu-jin': 'Yu Jin',
  'hong-yi': 'Hong Yi',
  'ming-zhe': 'Ming Zhe',
  'an-ning': 'An Ning',
  'zhi-xing': 'Zhi Xing',
  'yo-rin': 'Yo Rin',
};

/** Nama di rekor: nama pemain (jika diisi) → nama pendekar → Pemain */
function displayNameFrom(progress: PlayerProgress, override?: string): string {
  const n = (override ?? progress.playerName ?? '').trim();
  if (n) return n;
  const charName = CHAR_DISPLAY_NAMES[progress.preferredCharacter || ''];
  return charName || 'Pemain';
}

export function recordGameResult(
  levelId: string,
  score: number,
  meta?: RecordMeta
): { highScore: number; isNewRecord: boolean } {
  const safeScore = finiteNonNeg(score, MAX_SCORE) ?? 0;
  const progress = loadProgress();
  const prev = progress.highScores[levelId] ?? 0;
  const isNewRecord = safeScore > prev;
  const highScore = Math.max(prev, safeScore);

  const patch: Partial<PlayerProgress> = {
    highScores: {
      ...progress.highScores,
      [levelId]: highScore,
    },
    totalGamesPlayed: Math.min(
      (progress.totalGamesPlayed ?? 0) + 1,
      MAX_GAMES
    ),
  };

  if (isNewRecord) {
    const rec: ScoreRecord = {
      score: highScore,
      by: displayNameFrom(progress, meta?.playerName),
      at: new Date().toISOString(),
      inputMode: meta?.inputMode ?? progress.preferredMode ?? 'slice',
      arena: meta?.arena ?? progress.preferredArena ?? 'static',
      levelId,
    };
    patch.highScoreRecords = {
      ...(progress.highScoreRecords || {}),
      [levelId]: rec,
    };
  }

  updateProgress(patch);
  return { highScore, isNewRecord };
}

/**
 * Rekor petualangan: SATU angka tertinggi per kota (Anak + Pendekar digabung).
 * Jika rekor baru, pathMode di detail = jalur saat skor itu tercapai.
 */
export function recordAdventureScore(
  cityId: string,
  score: number,
  meta?: RecordMeta
): { highScore: number; isNewRecord: boolean } {
  const safeScore = finiteNonNeg(score, MAX_SCORE) ?? 0;
  const progress = loadProgress();
  const pathMode: AdventurePathMode =
    progress.adventurePathMode === 'anak' ? 'anak' : 'pendekar';
  const prev = progress.adventureHighScores?.[cityId] ?? 0;
  const isNewRecord = safeScore > prev;
  const highScore = Math.max(prev, safeScore);

  const patch: Partial<PlayerProgress> = {
    adventureHighScores: {
      ...(progress.adventureHighScores || {}),
      [cityId]: highScore,
    },
  };

  if (isNewRecord) {
    const rec: ScoreRecord = {
      score: highScore,
      by: displayNameFrom(progress, meta?.playerName),
      at: new Date().toISOString(),
      inputMode: meta?.inputMode ?? progress.preferredMode ?? 'slice',
      arena: meta?.arena ?? progress.preferredArena ?? 'static',
      tempoId: meta?.tempoId,
      pathMode,
    };
    patch.adventureScoreRecords = {
      ...(progress.adventureScoreRecords || {}),
      [cityId]: rec,
    };
  }

  updateProgress(patch);
  return { highScore, isNewRecord };
}

/** Format tanggal singkat untuk Dojo (lokal ID) */
export function formatRecordDate(iso: string | undefined): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const loc = getLang() === 'en' ? 'en-GB' : 'id-ID';
    return d.toLocaleDateString(loc, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export function arenaLabel(arena: ArenaStyle | undefined): string {
  if (arena === 'agility') return t('modeAgility');
  if (arena === 'pass') return t('modePass');
  return t('modeStatic');
}

export function inputModeLabel(mode: InputMode | undefined): string {
  return mode === 'tap' ? t('modeTap') : t('modeSlice');
}
