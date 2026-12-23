/**
 * Kungfu Math — Root component (Home / Game / Settings / Result / Dojo).
 * ---------------------------------------------------------------------
 * Author       : Lim Edmon
 * Built with   : AI coding partners (including Grok / xAI and others),
 *                as development assistants — final product owned by author
 * Created      : September 2026
 * Project type : Personal educational game (consumer / community)
 *
 * Copyright (c) 2026 Lim Edmon. All Rights Reserved.
 * Proprietary — not open source. See LICENSE and README.
 *
 * Disclaimer:
 * Provided as-is for education and personal play. Not audited for
 * production security, payments, or sensitive data. Unauthorized
 * copying, redistribution, or claiming this work as your own is
 * prohibited without prior written permission from the author.
 * ---------------------------------------------------------------------
 */

import React, { useState, useEffect, useRef } from 'react';
import Home, { type PlayKind } from './pages/Home';
import Game from './pages/Game';
import PathGame from './pages/PathGame';
import Settings from './pages/Settings';
import Tutorial from './components/Tutorial';
import Dojo from './pages/Dojo';
import Footer from './components/Footer';
import BottomNav, { type NavTab } from './components/BottomNav';
import AdventureMap from './components/AdventureMap';
import { playMenuBgm, stopAllMusic, installMusicBackgroundGuard } from './lib/sound';
import { applySeasonToDocument, getActiveSeasonAttr, seasonHas, setSeasonForce } from './lib/season';
import {
  detectMilestone,
  isRegionLastCity,
  milestoneQuote,
  milestoneTitle,
  type MilestoneInfo,
} from './lib/celebration';
import { getCharacterById, getAttackAnimSrc, getConquerorAnimSrc, getConquerorStillSrc } from './lib/characters';
import { preloadConqueror, clearConquerorCache } from './lib/conquerorCache';
/** BG letterbox ≈ sampel border GIF conqueror per karakter */
const CONQUEROR_BG: Record<string, string> = {
  'yu-jin': '#eaeaea',
  'hong-yi': '#ededed',
  'ming-zhe': '#eceeec',
  'yo-rin': '#ededec',
  'an-ning': '#eeefed',
  'zhi-xing': '#f4f4f3',
};
import type { ArenaStyle, CharacterId, InputMode, PracticeSessionKind, SprintLength} from './lib/types';
import type { DifficultyLevel } from './lib/levels';
import { getLevelById } from './lib/levels';
import {
  loadProgress,
  recordGameResult,
  recordAdventureScore,
  updateProgress,
  applyDevLockAccess,
  isDevUnlockActive,
  tryImportProgressFromUrl,
  getActivePathMode,
  getPathHighScores,
} from './lib/storage';
import {
  getOnboardingPhase,
  advanceOnboardingAfterRun,
  restartOnboarding,
  declineOnboardingRedo,
} from './lib/onboarding';
import { evaluateStoryFirsts } from './lib/storyFirsts';
import {
  ADVENTURE_CITIES,
  getCityById,
  getEffectiveTargetScore,
  getCountryNameId,
  getCountryNameEn,
  getNextCityId,
  getNextPlayableCityId,
  withSecretCitiesIfEligible,
  isSecretCityId,
  getAdventureDifficulty,
  pickCityFunFact,
  cityBgCandidates,
  MVP_REGION_LAST_CITY_ID,
  MVP_REGION_UNLOCK_MSG,
  isRegionCrossing,
  clearMapSession,
  buildRegionUnlockMessage,
  getRegionLabel,
} from './lib/adventure';
import { setLang, detectLangFromDevice, t, getLang } from './lib/i18n';
import { useOnline, getIsOnline } from './lib/offline';
import OfflineBanner from './components/OfflineBanner';
import {
  nextDailyStreak,
  evaluateNewBadges,
  getBadgeDef,
} from './lib/badges';
import './styles/theme.css';
import './App.css';


/** Tangkap error render Progres agar tidak blank full app */
class DojoErrorBoundary extends React.Component<
  { children: React.ReactNode; onError?: () => void },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(err: unknown) {
    console.error('Dojo crash', err);
    this.props.onError?.();
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="dojo-page" style={{ padding: '1.25rem' }}>
          <p role="alert">{t('dojoLoadError')}</p>
          <button type="button" className="btn-primary" onClick={() => this.setState({ hasError: false })}>
            {t('offlinePopupOk')}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

type Screen = 'home' | 'game' | 'result' | 'settings' | 'dojo';


/** Nama kota saja (tanpa negara) */
function formatCityName(city: { nameId: string; nameEn: string } | null | undefined): string {
  if (!city) return '';
  return getLang() === 'en' ? city.nameEn : city.nameId;
}

/** Nama negara lengkap */
function formatCountryName(city: { countryId: string } | null | undefined): string {
  if (!city) return '';
  return getLang() === 'en'
    ? getCountryNameEn(city.countryId)
    : getCountryNameId(city.countryId);
}

/** Kota + negara satu baris (teks biasa / headline) */
function formatCityCountry(city: { nameId: string; nameEn: string; countryId: string } | null | undefined): string {
  if (!city) return '';
  const name = formatCityName(city);
  const country = formatCountryName(city);
  return `${name} (${country})`;
}

/** Label tombol 2 baris: baris1 + (negara) di bawah — hindari kepotong nama panjang */
function CityCountryButtonLabel({
  prefix,
  city,
}: {
  prefix: string;
  city: { nameId: string; nameEn: string; countryId: string };
}) {
  const name = formatCityName(city);
  const country = formatCountryName(city);
  return (
    <span className="btn-city-stack">
      <span className="btn-city-line1">
        {prefix} {name}
      </span>
      <span className="btn-city-line2">({country})</span>
    </span>
  );
}

function resultHeadline(
  grade: string,
  isNewRecord: boolean,
  score: number,
  opts?: { passedCity?: boolean; cityName?: string; journeyComplete?: boolean }
): { title: string; sub: string; tone: string } {
  if (opts?.journeyComplete) {
    return {
      title: t('journeyEndTitle'),
      sub: t('journeyEndBody'),
      tone: 'record',
    };
  }
  if (isNewRecord) {
    return {
      title: t('newRecord'),
      sub: t('newRecordSub'),
      tone: 'record',
    };
  }
  if (opts?.passedCity) {
    return {
      title: t('cityCleared'),
      sub: opts.cityName
        ? getLang() === 'en'
          ? `Target in ${opts.cityName} reached. You can continue to the next city!`
          : `Target ${opts.cityName} tercapai. Kamu bisa lanjut ke kota berikut!`
        : getLang() === 'en'
          ? 'City target reached. You can continue to the next city!'
          : 'Target kota tercapai. Kamu bisa lanjut ke kota berikut!',
      tone: 'great',
    };
  }
  if (grade === 'S' || grade === 'A') {
    return {
      title: 'Keren banget!',
      sub: 'Hitunganmu sudah jago, pendekar!',
      tone: 'great',
    };
  }
  if (grade === 'B') {
    return {
      title: 'Bagus semangat!',
      sub: 'Sudah bagus. Coba sekali lagi biar lebih tinggi!',
      tone: 'good',
    };
  }
  if (score <= 0) {
    return {
      title: t('timeUp'),
      sub: 'Tidak apa-apa. Yuk coba lagi!',
      tone: 'try',
    };
  }
  return {
    title: 'Sudah berusaha!',
    sub: t('timeUpSub'),
    tone: 'try',
  };
}

function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [selectedMode, setSelectedMode] = useState<InputMode>('slice');
  const [selectedArena, setSelectedArena] = useState<ArenaStyle>('static');
  const [practiceSessionKind, setPracticeSessionKind] = useState<PracticeSessionKind>('grade');
  const [sprintLength, setSprintLength] = useState<SprintLength>(5);
  const [playKind, setPlayKind] = useState<PlayKind>('latihan');
  const [adventureDiffId, setAdventureDiffId] = useState('ringan');
  const [passedCity, setPassedCity] = useState(false);
  /** Gagal tembus target kota beruntun (session) → hint mode lebih sulit */
  const [cityFailStreak, setCityFailStreak] = useState(0);
  const [funFact, setFunFact] = useState<string | null>(null);
  /** Fun fact: popup manual close (anak sempat baca) */
  const [funFactOpen, setFunFactOpen] = useState(false);
  const [nextCityId, setNextCityId] = useState<string | null>(null);
  /** Lolos kota terakhir region → wajib balik peta, bukan lanjut langsung */
  const [regionCrossing, setRegionCrossing] = useState(false);
  const [regionUnlockMsg, setRegionUnlockMsg] = useState('');
  const [storyHypePrimary, setStoryHypePrimary] = useState('');
  const [storyHypeSecondary, setStoryHypeSecondary] = useState('');
  /** Transisi full-screen peta + pesawat sebelum masuk kota berikutnya */
  const [travelOverlay, setTravelOverlay] = useState<
    null | { fromId: string; toId: string; phase: 'in' | 'out' }
  >(null);
  /** BG kota tujuan — standby di belakang peta saat transisi */
  const [travelCityBg, setTravelCityBg] = useState<string | null>(null);
  const [lastCityId, setLastCityId] = useState('jakarta');
  /** Sesi dimulai saat offline → jangan rekam rekor/badge/streak */
  const [offlineSession, setOfflineSession] = useState(false);
  const online = useOnline();
  const [offlineNavPopup, setOfflineNavPopup] = useState(false);
  /** Internet putus di tengah mode yang butuh koneksi */
  const [offlineMidOpen, setOfflineMidOpen] = useState(false);
  const wasOnlineRef = useRef(true);
  const [homePlayKind, setHomePlayKind] = useState<PlayKind | undefined>(undefined);
  const [homeKey, setHomeKey] = useState(0);
  const [celebrateOpen, setCelebrateOpen] = useState(false);
  const [milestoneInfo, setMilestoneInfo] = useState<MilestoneInfo | null>(null);
  /** null | spotlight (GIF) | callout (foto + omongan) */
  const [milestonePhase, setMilestonePhase] = useState<'play' | 'banner' | null>(null);
  const [bannerTyped, setBannerTyped] = useState('');
  const [secretDiscoverOpen, setSecretDiscoverOpen] = useState(false);
  const [journeyEndOpen, setJourneyEndOpen] = useState(false);
  const [newBadges, setNewBadges] = useState<string[]>([]);
  const [lastMaxCombo, setLastMaxCombo] = useState(0);
  const [lastSprintMs, setLastSprintMs] = useState<number | null>(null);
  const [lastSprintLen, setLastSprintLen] = useState<number | null>(null);
  const [lastSprintBestMs, setLastSprintBestMs] = useState<number | null>(null);
  const [forceOps, setForceOps] = useState<
    Array<'add' | 'sub' | 'mul' | 'div'> | undefined
  >(undefined);
  const [selectedCharacterId, setSelectedCharacterId] =
    useState<CharacterId | null>(null);
  const [selectedLevel, setSelectedLevel] =
    useState<DifficultyLevel>('pemula');
  const [lastScore, setLastScore] = useState(0);
  const [lastGrade, setLastGrade] = useState('C');
  const [lastHighScore, setLastHighScore] = useState(0);
  const [isNewRecord, setIsNewRecord] = useState(false);

  // Tema, bahasa, preferensi dari localStorage saat app dibuka
  const [langTick, setLangTick] = useState(0);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [tutorialFromSettings, setTutorialFromSettings] = useState(false);
  const [onboardIntro, setOnboardIntro] = useState(false);
  const [onboardRedoOpen, setOnboardRedoOpen] = useState(false);
  const [onboardToast, setOnboardToast] = useState('');
  useEffect(() => {
    const p = loadProgress();
    document.documentElement.setAttribute(
      'data-theme',
      p.displayMode || 'siang'
    );
    applySeasonToDocument(getActiveSeasonAttr());
    setSelectedMode(p.preferredMode || 'slice');
    setSelectedLevel(p.preferredLevel || 'pemula');
    if (p.preferredCharacter) {
      setSelectedCharacterId(p.preferredCharacter);
    }
    // Bahasa: manual jika sudah dipilih; else auto (luar Indonesia → EN)
    let lang = p.language || 'id';
    if (!p.languageChosen) {
      const detected = detectLangFromDevice();
      lang = detected;
      if (detected !== p.language) {
        updateProgress({ language: detected });
      }
    }
    setLang(lang);
    setLangTick((n) => n + 1);
    // Onboarding journey / tutorial
    const prog0 = loadProgress();
    const phase0 = prog0.onboardingPhase ?? (prog0.tutorialSeen ? 'done' : 'intro');
    if (phase0 === 'intro') {
      setOnboardIntro(true);
      setTutorialFromSettings(false);
      setTutorialOpen(true);
    } else if (
      phase0 === 'done' &&
      !prog0.onboardingRedoOfferSeen &&
      (prog0.totalGamesPlayed > 0 || Object.keys(prog0.highScores || {}).length > 0)
    ) {
      setOnboardRedoOpen(true);
    }
  }, []);

  // Musik ikut pause saat minimize / ganti app (home + in-game)
  useEffect(() => {
    installMusicBackgroundGuard();
  }, []);

  // Menu / hasil: BGM default volume rendah. Jangan stop saat pindah tab (home↔dojo↔settings).
  // Hanya stop saat masuk game — Game.tsx yang atur musik kota / BGM main.
  // Delay singkat: cleanup unmount Game (stopAllMusic) bisa jalan setelah effect ini
  // kalau tanpa delay — musik hasil/adventure mati total.
  useEffect(() => {
    if (screen === 'game') return;
    playMenuBgm();
    const t = window.setTimeout(() => playMenuBgm(), 120);
    const t2 = window.setTimeout(() => playMenuBgm(), 400);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(t2);
    };
  }, [screen]);

  // Import progres dari ?km= / ?progress= (lintas domain / share link)
  useEffect(() => {
    try {
      tryImportProgressFromUrl();
    } catch {
      /* ignore */
    }
  }, []);

  // Semua cheat hilang saat user tutup tab / keluar PWA
  useEffect(() => {
    const clearCheats = () => {
      try {
        setSeasonForce(null);
        sessionStorage.removeItem('kungfu-math-playdebug');
        sessionStorage.removeItem('kungfu-math-half-targets');
        clearMapSession();
        void clearConquerorCache();
        if (isDevUnlockActive()) applyDevLockAccess();
      } catch {
        /* ignore */
      }
    };
    window.addEventListener('pagehide', clearCheats);
    return () => window.removeEventListener('pagehide', clearCheats);
  }, []);

  // Ucapan selamat: auto-close singkat; ketuk juga bisa tutup
  useEffect(() => {
    if (!celebrateOpen) return;
    const t = setTimeout(() => setCelebrateOpen(false), 3000);
    return () => clearTimeout(t);
  }, [celebrateOpen]);

  /**
   * Conqueror: file asli loop infinite di browser.
   * Solusi: still selalu di bawah; GIF di atas; di 3200ms (sebelum loop 3390ms)
   * sembunyikan GIF → still hold + banner. Tidak ada putar ulang.
   */
  const conquerorTimerRef = useRef<number | null>(null);
  const conquerorScheduledRef = useRef(false);
  const [conquerorGifOn, setConquerorGifOn] = useState(true);

  useEffect(() => {
    if (milestonePhase === 'play') {
      setConquerorGifOn(true);
      conquerorScheduledRef.current = false;
      return;
    }
    if (milestonePhase === null) {
      setConquerorGifOn(true);
      conquerorScheduledRef.current = false;
    }
    if (conquerorTimerRef.current != null) {
      window.clearTimeout(conquerorTimerRef.current);
      conquerorTimerRef.current = null;
    }
  }, [milestonePhase]);

  // Fallback: kalau onLoad gagal, freeze di 3.2s dari mulai play
  useEffect(() => {
    if (milestonePhase !== 'play') return;
    const fallback = window.setTimeout(() => {
      setConquerorGifOn(false);
      setMilestonePhase((p) => (p === 'play' ? 'banner' : p));
    }, 4000);
    return () => window.clearTimeout(fallback);
  }, [milestonePhase]);

  const scheduleBannerAfterGif = () => {
    if (milestonePhase !== 'play') return;
    if (conquerorScheduledRef.current) return;
    conquerorScheduledRef.current = true;
    if (conquerorTimerRef.current != null) {
      window.clearTimeout(conquerorTimerRef.current);
    }
    // 3200ms < 3390ms total → stop SEBELUM frame 1 loop lagi
    conquerorTimerRef.current = window.setTimeout(() => {
      setConquerorGifOn(false);
      setMilestonePhase((p) => (p === 'play' ? 'banner' : p));
      conquerorTimerRef.current = null;
    }, 3200);
  };

  // Typewriter teks banner Region Takluk
  useEffect(() => {
    if (milestonePhase !== 'banner' || !milestoneInfo) {
      setBannerTyped('');
      return;
    }
    const lang = getLang() === 'en' ? 'en' : 'id';
    const full = milestoneQuote(milestoneInfo, lang);
    setBannerTyped('');
    let i = 0;
    const id = window.setInterval(() => {
      i += 1;
      setBannerTyped(full.slice(0, i));
      if (i >= full.length) window.clearInterval(id);
    }, 28);
    return () => window.clearInterval(id);
  }, [milestonePhase, milestoneInfo]);

    const handleStartGame = (
    mode: InputMode,
    characterId: CharacterId,
    level: DifficultyLevel,
    arena: ArenaStyle = 'static',
    kind: PlayKind = 'latihan',
    diffId: string = 'normal',
    opsForce?: Array<'add' | 'sub' | 'mul' | 'div'>,
    adventureCityIdArg?: string,
    sessionKind: PracticeSessionKind = 'grade',
    sprintLen: SprintLength = 5
  ) => {
    setSelectedMode(mode);
    setSelectedArena(arena);
    setSelectedCharacterId(characterId);
    setSelectedLevel(level);
    setPlayKind(kind);
    setAdventureDiffId(diffId || 'normal');
    setForceOps(kind === 'latihan' ? opsForce : undefined);
    setPracticeSessionKind(kind === 'latihan' ? sessionKind : 'grade');
    setSprintLength(sprintLen || 5);
    // Kota petualangan: pakai yang terlihat di UI (cityId), jangan andalkan storage lama
    const cityForRun =
      kind === 'petualangan'
        ? adventureCityIdArg || loadProgress().adventureCityId || 'jakarta'
        : undefined;
    if (cityForRun) {
      setLastCityId(cityForRun);
      updateProgress({ adventureCityId: cityForRun });
    }
    // Simpan pilihan terakhir → "Kembali ke peta" bisa isi default lagi
    updateProgress({
      preferredMode: mode,
      preferredCharacter: characterId,
      preferredLevel: level,
      preferredArena: arena,
      preferredAdventureDiff: diffId || 'normal',
      ...(cityForRun ? { adventureCityId: cityForRun } : {}),
    });
    setOfflineSession(!getIsOnline());
    // Preload conqueror hanya jika kota ini berpotensi milestone (hemat)
    if (kind === 'petualangan' && cityForRun) {
      const nearMilestone =
        isRegionLastCity(cityForRun) ||
        cityForRun === 'new-york' ||
        cityForRun === 'north-pole' ||
        cityForRun === 'south-pole';
      if (nearMilestone) void preloadConqueror(characterId);
    }
    setScreen('game');
  };

  const handleExitGame = () => {
    void clearConquerorCache();
    setHomePlayKind(undefined);
    setHomeKey((k) => k + 1);
    setScreen('home');
  };

  const handleContinueNextCity = () => {
    if (regionCrossing) return; // wajib lewat peta
    if (!nextCityId || !selectedCharacterId) return;
    const fromId = lastCityId || loadProgress().adventureCityId || 'jakarta';
    const toId = nextCityId;
    updateProgress({ adventureCityId: toId });
    setLastCityId(toId);
    setPassedCity(false);
    setNextCityId(null);
    setRegionCrossing(false);
    setRegionUnlockMsg('');
    setStoryHypePrimary('');
    setStoryHypeSecondary('');
    setFunFact(null);
    setFunFactOpen(false);
    // Game kota tujuan mount di belakang peta (holdStart) — BG/HUD ready
    if (
      isRegionLastCity(toId) ||
      toId === 'new-york' ||
      toId === 'north-pole' ||
      toId === 'south-pole'
    ) {
      void preloadConqueror(selectedCharacterId);
    }
    setScreen('game');
    setTravelOverlay({ fromId, toId, phase: 'in' });
  };

  const finishTravelToGame = () => {
    // Lepas peta → countdown game mulai (sudah ready di belakang)
    setTravelOverlay(null);
    setScreen('game');
  };

  const handleTravelOverlayDone = () => {
    // Dipanggil setelah pesawat landed + 0.5s — fade peta singkat
    setTravelOverlay((prev) => (prev ? { ...prev, phase: 'out' } : null));
    window.setTimeout(() => {
      finishTravelToGame();
    }, 700);
  };

  const handleBackToAdventureMap = () => {
    void clearConquerorCache();
    const played = lastCityId || loadProgress().adventureCityId || 'jakarta';
    /**
     * Setelah takluk region: panel pilih kota harus di region BARU (kota pertama
     * yang baru terbuka), supaya user ngeh jalur lanjut — bukan tetap di region lama.
     * Tanpa region-crossing: tetap di kota yang baru dimainkan.
     */
    const pick =
      regionCrossing && nextCityId ? nextCityId : played;
    updateProgress({ adventureCityId: pick });
    // Tandai sekali: Home buka panel region aktif + scroll chip ke kota baru
    try {
      if (regionCrossing && nextCityId) {
        sessionStorage.setItem('km-region-just-unlocked', nextCityId);
      }
    } catch {
      /* ignore */
    }
    setRegionCrossing(false);
    setRegionUnlockMsg('');
    setStoryHypePrimary('');
    setStoryHypeSecondary('');
    setHomePlayKind('petualangan');
    setHomeKey((k) => k + 1);
    setScreen('home');
  };

  const handleFinishGame = (
    score: number,
    grade: string,
    runMeta?: {
      maxCombo: number;
      perfect: boolean;
      sprintMs?: number;
      sessionKind?: string;
      sprintLength?: number;
    }
  ) => {
    // Selalu ke result — jangan biarkan layar game blank jika error di tengah
    try {
      handleFinishGameInner(score, grade, runMeta);
    } catch (err) {
      console.error('handleFinishGame', err);
      setLastScore(score);
      setLastGrade(grade || 'C');
      setScreen('result');
    }
  };

  const handleFinishGameInner = (
    score: number,
    grade: string,
    runMeta?: {
      maxCombo: number;
      perfect: boolean;
      sprintMs?: number;
      sessionKind?: string;
      sprintLength?: number;
    }
  ) => {
    const prog0 = loadProgress();
    const maxCombo = runMeta?.maxCombo ?? 0;
    setLastMaxCombo(maxCombo);
    // Sprint rekor waktu (latihan, online)
    let sprintIsNewRecord = false;
    if (
      !offlineSession &&
      playKind === 'latihan' &&
      runMeta?.sessionKind === 'sprint' &&
      typeof runMeta.sprintMs === 'number' &&
      runMeta.sprintMs > 0
    ) {
      const len: SprintLength =
        runMeta.sprintLength === 20
          ? 20
          : runMeta.sprintLength === 10
            ? 10
            : 5;
      // Hanya 1 rekor per kategori sprint (5 / 10 / 20 soal)
      const key = String(len);
      const prevMap = { ...(prog0.sprintBestMs || {}) };
      // Ambil best lama untuk panjang ini (termasuk key format lama level|len|…)
      let prevBest: number | undefined = prevMap[key];
      for (const [k, v] of Object.entries(prevMap)) {
        if (typeof v !== 'number' || v <= 0) continue;
        const parts = k.split('|');
        const lenPart = parts.length >= 2 ? parts[1] : parts[0];
        if (lenPart === key && (prevBest == null || v < prevBest)) prevBest = v;
      }
      const isBest = prevBest == null || runMeta.sprintMs < prevBest;
      if (isBest) {
        const cleaned: Record<string, number> = {};
        for (const [k, v] of Object.entries(prevMap)) {
          if (typeof v !== 'number' || v <= 0) continue;
          const parts = k.split('|');
          const lenPart = parts.length >= 2 ? parts[1] : parts[0];
          // buang key lama/sisa untuk panjang yang sama; simpan panjang lain
          if (lenPart === key) continue;
          // normalisasi key panjang lain jadi "5"/"10"/"20"
          const n = Number(lenPart);
          if (n === 5 || n === 10 || n === 20) {
            if (cleaned[String(n)] == null || v < cleaned[String(n)]) {
              cleaned[String(n)] = v;
            }
          }
        }
        cleaned[key] = runMeta.sprintMs;
        const metaMap = { ...(prog0.sprintBestMeta || {}) };
        // bersihkan meta key lama untuk panjang ini
        for (const mk of Object.keys(metaMap)) {
          const parts = mk.split('|');
          const lenPart = parts.length >= 2 ? parts[1] : parts[0];
          if (lenPart === key || mk === key) delete metaMap[mk];
        }
        metaMap[key] = `${selectedLevel}|${selectedArena}|${selectedMode}`;
        updateProgress({ sprintBestMs: cleaned, sprintBestMeta: metaMap });
        sprintIsNewRecord = true;
      }
      setLastSprintMs(runMeta.sprintMs);
      setLastSprintLen(len);
      setLastSprintBestMs(
        isBest ? runMeta.sprintMs : (prevBest as number)
      );
    } else {
      setLastSprintMs(null);
      setLastSprintLen(null);
      setLastSprintBestMs(null);
    }

    // Offline session: latihan murni, tidak ubah progress / rekor / badge
    if (offlineSession) {
      setLastScore(score);
      setLastGrade(grade);
      setLastHighScore(prog0.highScores?.[selectedLevel] ?? 0);
      setIsNewRecord(false);
      setPassedCity(false);
      setNextCityId(null);
      setRegionCrossing(false);
      setRegionUnlockMsg('');
      setStoryHypePrimary('');
      setStoryHypeSecondary('');
      setFunFact(null);
      setFunFactOpen(false);
      setJourneyEndOpen(false);
      setNewBadges([]);
      setCelebrateOpen(false);
      setScreen('result');
      return;
    }

    const meta = {
      playerName: prog0.playerName,
      inputMode: selectedMode,
      arena: selectedArena,
      tempoId: playKind === 'petualangan' ? adventureDiffId : undefined,
    };
    const { highScore, isNewRecord: neu } = recordGameResult(
      selectedLevel,
      score,
      meta
    );
    setLastScore(score);
    setLastGrade(grade);
    setLastHighScore(highScore);
    // Sprint: rekor waktu; non-sprint: rekor skor — jangan timpa sprint
    setIsNewRecord(sprintIsNewRecord || neu);
    setPassedCity(false);
    setNextCityId(null);
    setFunFact(null);
    setFunFactOpen(false);
    setJourneyEndOpen(false);
    setNewBadges([]);
    setMilestoneInfo(null);
    setMilestonePhase(null);

    const perfect = !!runMeta?.perfect;
    let passed = false;
    let nextId: string | null = null;
    let pendingFunFact = false;
    let pendingAtEnd = false;
    let cityId = prog0.adventureCityId || 'jakarta';
    let prevCityHs = 0;

    if (playKind === 'petualangan') {
      const prog = loadProgress();
      cityId = prog.adventureCityId || 'jakarta';
      setLastCityId(cityId);
      const city = getCityById(cityId);
      prevCityHs = prog.adventureHighScores?.[cityId] ?? 0;
      recordAdventureScore(cityId, score, meta);
      let unlocked = [...(prog.adventureUnlocked || ['jakarta'])];
      if (!unlocked.includes('jakarta')) unlocked = ['jakarta', ...unlocked];
      // Setelah skor tersimpan: buka Jalur Misteri jika New York sudah lolos (jalur aktif)
      {
        const progNow0 = loadProgress();
        const pathM = getActivePathMode(progNow0);
        const hsNow = getPathHighScores(progNow0, pathM);
        const beforeSecret = unlocked.includes('north-pole');
        unlocked = withSecretCitiesIfEligible(unlocked, hsNow, pathM);
        const afterSecret = unlocked.includes('north-pole');
        const progNow = loadProgress();
        if (!beforeSecret && afterSecret && !progNow.secretDiscoverShown) {
          setSecretDiscoverOpen(true);
        }
      }
      if (score >= getEffectiveTargetScore(city, getActivePathMode(prog))) {
        passed = true;
        let playDbg = false;
        try {
          const q = new URLSearchParams(window.location.search);
          playDbg =
            q.get('playdebug') === '1' ||
            q.get('debug') === '1' ||
            sessionStorage.getItem('kungfu-math-playdebug') === '1';
        } catch {
          playDbg = false;
        }
        nextId = playDbg
          ? getNextCityId(cityId)
          : getNextPlayableCityId(cityId, unlocked);
        if (nextId && !unlocked.includes(nextId)) {
          unlocked = [...unlocked, nextId];
        }
      }
      // Batas region: narasi pendekar + wajib kembali ke peta
      {
        const lastOfReg = isRegionLastCity(cityId);
        const cross =
          !!(passed && nextId && isRegionCrossing(cityId, nextId)) ||
          (passed && lastOfReg);
        if (cross) {
          const fromR = getCityById(cityId).regionId;
          const toR = nextId
            ? getCityById(nextId).regionId
            : fromR;
          setRegionCrossing(true);
          setRegionUnlockMsg(
            nextId && fromR !== toR
              ? buildRegionUnlockMessage(
                  fromR,
                  toR,
                  getLang() === 'en' ? 'en' : 'id'
                )
              : getLang() === 'en'
                ? `You have conquered this region. Return to the map.`
                : `Region ini sudah ditaklukkan. Kembalilah ke peta.`
          );
        } else {
          setRegionCrossing(false);
          setRegionUnlockMsg('');
        }
      }

      // Jika kota berikutnya beda region → simpan fokus ke kota itu (peta buka region baru)
      const progressPatch: {
        adventureUnlocked: string[];
        adventureCityId?: string;
      } = {
        adventureUnlocked: unlocked,
      };
      // Fokus peta ke kota yang baru terbuka (region baru jadi current)
      if (passed && nextId) {
        progressPatch.adventureCityId = nextId;
      }
      updateProgress(progressPatch);
      setPassedCity(passed);
      setNextCityId(nextId);
      if (!passed) {
        setStoryHypePrimary('');
        setStoryHypeSecondary('');
      }
      if (passed) setCityFailStreak(0);
      else setCityFailStreak((n) => n + 1);
      const fact = passed ? pickCityFunFact(cityId) : null;
      setFunFact(fact);
      // Normal: ujung = Port Moresby. Playdebug: ujung = New York (data penuh).
      const atEnd = passed && !nextId;
      pendingFunFact = !!fact && !atEnd;
      pendingAtEnd = atEnd;
      setFunFactOpen(false); // ditunda jika ada milestone banner
      setJourneyEndOpen(atEnd);
    }

    // Streak + combo + perfect-city + badges
    const progA = loadProgress();
    const streakInfo = nextDailyStreak(progA.lastPlayDate, progA.dailyStreak || 0);
    const maxComboPractice =
      playKind === 'latihan'
        ? Math.max(progA.maxComboPractice || 0, maxCombo)
        : progA.maxComboPractice || 0;
    const maxComboAdventure =
      playKind === 'petualangan'
        ? Math.max(progA.maxComboAdventure || 0, maxCombo)
        : progA.maxComboAdventure || 0;
    let perfectCityStreak = progA.perfectCityStreak || 0;
    if (playKind === 'petualangan' && passed) {
      perfectCityStreak = perfect ? perfectCityStreak + 1 : 0;
    }
    const clearedCityIds = ADVENTURE_CITIES.filter((c) => {
      const hs = (loadProgress().adventureHighScores || {})[c.id] ?? 0;
      return hs >= c.targetScore;
    }).map((c) => c.id);
    const citiesUnlocked = (loadProgress().adventureUnlocked || ['jakarta']).length;
    const newly = evaluateNewBadges({
      already: (progA.badges || []).filter((id) => id !== 'region_sea'),
      totalGames: progA.totalGamesPlayed || 0,
      dailyStreak: streakInfo.streak,
      maxComboPractice,
      maxComboAdventure,
      citiesUnlocked,
      perfectCityStreak,
      runPerfect: perfect,
      justClearedCityId: passed ? cityId : null,
      clearedCityIds,
      sprintBestMs: progA.sprintBestMs || {},
    });
    const badges = [
      ...(progA.badges || []).filter((id) => id !== 'region_sea'),
      ...newly,
    ];
    updateProgress({
      dailyStreak: streakInfo.streak,
      lastPlayDate: streakInfo.lastPlayDate,
      maxComboPractice,
      maxComboAdventure,
      perfectCityStreak,
      badges,
    });
    if (newly.length) setNewBadges(newly);

    const willCelebrate =
      sprintIsNewRecord ||
      neu ||
      passed ||
      grade === 'S' ||
      grade === 'A' ||
      newly.length > 0;
    setCelebrateOpen(willCelebrate);

    // Milestone spotlight: region / New York / kedua kutub
    if (playKind === 'petualangan' && passed) {
      const hsAll = loadProgress().adventureHighScores || {};
      // Pastikan skor kota ini terhitung untuk deteksi kutub
      hsAll[cityId] = Math.max(hsAll[cityId] ?? 0, score);
      const ms = detectMilestone(cityId, passed, nextId, hsAll);
      if (ms) {
        setMilestoneInfo(ms);
        setMilestonePhase('play');
        setFunFactOpen(false);
      } else if (pendingFunFact) {
        setFunFactOpen(true);
      }
    } else if (pendingFunFact) {
      setFunFactOpen(true);
    }

    // Cerita first-time: mode / arena / sesi / kota pertama per region
    try {
      if (!offlineSession) {
        const hyp = evaluateStoryFirsts({
          lang: getLang() === 'en' ? 'en' : 'id',
          isAdventure: playKind === 'petualangan',
          passedCity: playKind === 'petualangan' && passed,
          cityId: playKind === 'petualangan' ? cityId : undefined,
          prevCityHs: playKind === 'petualangan' ? prevCityHs : undefined,
          cityTarget:
            playKind === 'petualangan' ? getCityById(cityId).targetScore : undefined,
          inputMode: selectedMode,
          arena: selectedArena,
          sessionKind: (runMeta?.sessionKind as string) || 'grade',
        });
        setStoryHypePrimary(hyp.primary || '');
        setStoryHypeSecondary(hyp.secondary || '');
      } else {
        setStoryHypePrimary('');
        setStoryHypeSecondary('');
      }
    } catch (e) {
      console.warn('story firsts', e);
    }

    // Journey onboarding: maju fase jika target latihan terbimbing tercapai
    try {
      if (playKind === 'latihan' && !offlineSession) {
        const before = getOnboardingPhase();
        const nextPhase = advanceOnboardingAfterRun({
          score,
          arena: selectedArena,
          isAdventure: false,
        });
        if (nextPhase !== before) {
          setOnboardToast(
            nextPhase === 'done' ? t('onboardAllDone') : t('onboardPhaseUp')
          );
          window.setTimeout(() => setOnboardToast(''), 3200);
        }
      }
    } catch (e) {
      console.warn('onboarding advance', e);
    }

    setScreen('result');
  };

  const handlePlayAgain = () => {
    if (selectedCharacterId) {
      setScreen('game');
    } else {
      setScreen('home');
    }
  };

  const scrollToTop = () => {
    const top = () => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      document.querySelectorAll('.app-main, .home-page, .dojo-page, .settings-page, .app').forEach((el) => {
        (el as HTMLElement).scrollTop = 0;
      });
    };
    top();
    requestAnimationFrame(top);
  };

  const handleNav = (tab: NavTab) => {
    // Offline: Progres tidak dibuka (bisa blank kalau screen=dojo & online=false).
    // Selalu paksa beranda + popup — jangan setScreen('dojo').
    if (!online && tab === 'dojo') {
      setScreen('home');
      setOfflineNavPopup(true);
      scrollToTop();
      return;
    }
    if (tab === 'home') setScreen('home');
    else if (tab === 'dojo') setScreen('dojo');
    else setScreen('settings');
    scrollToTop();
  };



  // Offline + screen dojo → beranda + popup (hindari main kosong)
  useEffect(() => {
    if (!online && screen === 'dojo') {
      setScreen('home');
      setOfflineNavPopup(true);
    }
  }, [online, screen]);

  // Internet putus di tengah petualangan / bola gerak → beri tahu, jangan paksa keluar
  useEffect(() => {
    const prev = wasOnlineRef.current;
    wasOnlineRef.current = online;
    if (prev && !online && screen === 'game') {
      const needsNet =
        playKind === 'petualangan' ||
        selectedArena === 'agility' ||
        selectedArena === 'pass';
      if (needsNet) setOfflineMidOpen(true);
    }
    // Online lagi → tutup soft notice
    if (online) setOfflineMidOpen(false);
  }, [online, screen, playKind, selectedArena]);

  // Setiap ganti layar → mulai dari atas
  useEffect(() => {
    scrollToTop();
    const t1 = window.setTimeout(scrollToTop, 0);
    const t2 = window.setTimeout(scrollToTop, 80);
    const t3 = window.setTimeout(scrollToTop, 200);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [screen]);

  const navActive: NavTab =
    screen === 'settings' ? 'settings' : screen === 'dojo' ? 'dojo' : 'home';

  // Sembunyikan menu bawah hanya saat main. Di hasil tetap tampil (fun fact di layer atas).
  const mapDebugMode = (() => {
    try {
      const q = new URLSearchParams(window.location.search);
      return q.get('mapdebug') === '1' || q.get('advdebug') === '1';
    } catch {
      return false;
    }
  })();
  const showChrome = screen !== 'game' && screen !== 'result' && !mapDebugMode;

  // Safety: jika animasi tidak selesai, tetap masuk game
  useEffect(() => {
    if (!travelOverlay || travelOverlay.phase !== 'in') return;
    const safety = window.setTimeout(() => {
      finishTravelToGame();
    }, 15000);
    return () => window.clearTimeout(safety);
  }, [travelOverlay?.fromId, travelOverlay?.toId, travelOverlay?.phase]);

  // Preload + set BG kota tujuan di belakang peta (siap sebelum fade)
  useEffect(() => {
    if (!travelOverlay?.toId) {
      setTravelCityBg(null);
      return;
    }
    let cancelled = false;
    const list = cityBgCandidates(travelOverlay.toId).filter(
      (u) => !u.includes('/dojo.')
    );
    const probe = (url: string) =>
      new Promise<boolean>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(true);
        img.onerror = () => resolve(false);
        img.src = url;
      });
    (async () => {
      for (const url of list) {
        if (cancelled) return;
        if (await probe(url)) {
          if (!cancelled) setTravelCityBg(url);
          return;
        }
      }
      if (!cancelled) {
        for (const fb of ['/cities/bg/default.webp', '/cities/bg/default.jpg']) {
          if (await probe(fb)) {
            if (!cancelled) setTravelCityBg(fb);
            return;
          }
        }
        if (!cancelled) setTravelCityBg(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [travelOverlay?.toId]);

  const showBottomNav = showChrome;
  const _lv = getLevelById(selectedLevel);
  const levelLabel = getLang() === 'en' ? _lv.labelEn : _lv.labelId;

  return (
    <div
      className={`app ${screen === 'game' ? 'is-game' : ''} ${
        showChrome ? 'has-bottom-nav' : ''
      }`}
    >
      <OfflineBanner online={online} />
      <main className="app-main">
        {screen === 'home' && (
          <Home
            key={`${homeKey}-${langTick}`}
            onStartGame={handleStartGame}
            initialPlayKind={homePlayKind}
            offline={!online}
          />
        )}

        {screen === 'dojo' && (
          online ? (
            <DojoErrorBoundary
              key={langTick}
              onError={() => {
                setScreen('home');
                setOfflineNavPopup(true);
              }}
            >
              <Dojo offline={false} />
            </DojoErrorBoundary>
          ) : (
            <div className="dojo-page offline-dojo-gate" role="status">
              <h1>{t('navProgres')}</h1>
              <p className="offline-need-net-body">{t('offlineProgressPopup')}</p>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  setScreen('home');
                  setOfflineNavPopup(false);
                }}
              >
                {t('offlinePopupOk')}
              </button>
            </div>
          )
        )}

        {screen === 'settings' && (
          <Settings
            onShowTutorial={() => {
              setTutorialFromSettings(true);
              setTutorialOpen(true);
            }}
            key={langTick}
            onBack={() => setScreen('home')}
            onLangChange={() => setLangTick((n) => n + 1)}
            offline={!online}
          />
        )}

        {screen === 'game' && selectedCharacterId && playKind === 'latihan' && practiceSessionKind === 'path' && (
          <PathGame
            key={`path-${selectedLevel}-${selectedArena}`}
            mode={selectedMode}
            characterId={selectedCharacterId}
            level={selectedLevel}
            arenaStyle={selectedArena}
            forceOps={forceOps}
            onExit={handleExitGame}
            onFinish={handleFinishGame}
          />
        )}
        {screen === 'game' && selectedCharacterId && !(playKind === 'latihan' && practiceSessionKind === 'path') && (
          <Game
            key={`game-${lastCityId}-${playKind}`}
            mode={selectedMode}
            characterId={selectedCharacterId}
            level={selectedLevel}
            holdStart={!!travelOverlay}
            arenaStyle={selectedArena}
            practiceSession={playKind === 'latihan' ? practiceSessionKind : 'grade'}
            sprintTarget={
              playKind === 'latihan' && practiceSessionKind === 'sprint'
                ? sprintLength
                : undefined
            }
            timeBonusSec={
              playKind === 'petualangan'
                ? getAdventureDifficulty(adventureDiffId).timeBonus
                : 0
            }
            timePenaltySec={
              playKind === 'petualangan'
                ? getAdventureDifficulty(adventureDiffId).timePenalty
                : 0
            }
            cityName={
              playKind === 'petualangan'
                ? formatCityCountry(getCityById(lastCityId || 'jakarta'))
                : undefined
            }
            cityId={
              playKind === 'petualangan'
                ? lastCityId || 'jakarta'
                : undefined
            }
            targetScore={
              playKind === 'petualangan'
                ? getEffectiveTargetScore(
                    lastCityId || 'jakarta',
                    getActivePathMode()
                  )
                : undefined
            }
            onExit={handleExitGame}
            forceOps={forceOps}
            tempoId={
              playKind === 'petualangan' ? adventureDiffId : undefined
            }
            onFinish={handleFinishGame}
          />
        )}

        {screen === 'result' && !travelOverlay && (() => {
          const city =
            playKind === 'petualangan' ? getCityById(lastCityId) : null;
          const nextCity = nextCityId ? getCityById(nextCityId) : null;
          const journeyComplete =
            playKind === 'petualangan' && passedCity && !nextCity;
          const headline = resultHeadline(lastGrade, isNewRecord, lastScore, {
            passedCity: playKind === 'petualangan' && passedCity && !journeyComplete,
            cityName: city ? formatCityCountry(city) : undefined,
            journeyComplete,
          });
          const celebrate =
            isNewRecord ||
            passedCity ||
            lastGrade === 'S' ||
            lastGrade === 'A' ||
            journeyComplete;
          return (
            <div className={`result-screen tone-${headline.tone}`}>
              {/* Ucapan selamat: layer atas, auto-close singkat */}
              {celebrate && celebrateOpen && (
                <button
                  type="button"
                  className="result-celebrate-overlay"
                  onClick={() => setCelebrateOpen(false)}
                  aria-label="Tutup ucapan"
                >
                  <div className="result-celebrate-box">
                    <div className="result-confetti" aria-hidden>
                      <span>🎉</span>
                      <span>✨</span>
                      <span>🎊</span>
                      <span>⭐</span>
                      <span>🏆</span>
                      <span>💫</span>
                    </div>
                    <p className="result-float-title">{headline.title}</p>
                    <p className="result-float-sub">{headline.sub}</p>
                  </div>
                </button>
              )}

              {/* Ujung jalur petualangan: popup khusus, tutup manual */}
              {milestoneInfo && (milestonePhase === 'play' || milestonePhase === 'banner') && (() => {
                const cid =
                  selectedCharacterId ||
                  loadProgress().preferredCharacter ||
                  'yu-jin';
                const lang = getLang() === 'en' ? 'en' : 'id';
                const bg = CONQUEROR_BG[cid] || '#ececeb';
                const holding = milestonePhase === 'banner';
                const fullQuote = milestoneQuote(milestoneInfo, lang);
                return (
                  <div
                    className="milestone-stage"
                    style={{ background: bg }}
                    role="dialog"
                    aria-modal="true"
                  >
                    <div className="milestone-main">
                      <div className="milestone-top-slot">
                        {holding && (
                          <div className="milestone-region-banner">
                            <p className="milestone-region-type">
                              {bannerTyped}
                              <span className="milestone-caret" aria-hidden>
                                {bannerTyped.length < fullQuote.length ? '|' : ''}
                              </span>
                            </p>
                            <button
                              type="button"
                              className="btn-primary milestone-region-btn"
                              onClick={() => {
                                setMilestonePhase(null);
                                setMilestoneInfo(null);
                                if (funFact && !journeyComplete) {
                                  setFunFactOpen(true);
                                }
                              }}
                            >
                              {lang === 'en' ? 'Continue' : 'Lanjut'}
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="milestone-gap" aria-hidden />
                      <div className="milestone-gif-wrap">
                        {/* Still selalu di bawah; GIF di atas lalu di-hide sebelum loop */}
                        <img
                          className="milestone-spotlight-gif milestone-still"
                          src={getConquerorStillSrc(cid)}
                          alt=""
                          draggable={false}
                        />
                        {conquerorGifOn && (
                          <img
                            className="milestone-spotlight-gif milestone-gif-anim"
                            src={getConquerorAnimSrc(cid)}
                            alt=""
                            draggable={false}
                            onLoad={() => scheduleBannerAfterGif()}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}


              {journeyComplete && journeyEndOpen && (
                <div
                  className="result-funfact-overlay result-journey-end-overlay"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="journey-end-title"
                >
                  <div className="result-funfact-modal result-journey-end-modal">
                    <p className="result-journey-emoji" aria-hidden>
                      🏆
                    </p>
                    <p id="journey-end-title" className="result-funfact-label">
                      {t('journeyEndTitle')}
                    </p>
                    <p className="result-funfact-text">{t('journeyEndBody')}</p>
                    <p className="result-journey-hint">{t('journeyEndHint')}</p>
                    <button
                      type="button"
                      className="btn-primary result-funfact-close"
                      onClick={() => setJourneyEndOpen(false)}
                    >
                      {t('btnGotIt')}
                    </button>
                  </div>
                </div>
              )}

              {/* Fun fact: layer bawah, HARUS ditutup manual agar anak sempat baca */}
              {funFact && passedCity && funFactOpen && !journeyComplete && (
                <div
                  className="result-funfact-overlay"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="funfact-title"
                >
                  <div className="result-funfact-modal">
                    <p id="funfact-title" className="result-funfact-label">
                      {t('knowTitle')}
                    </p>
                    <p className="result-funfact-text">{funFact}</p>
                    <button
                      type="button"
                      className="btn-primary result-funfact-close"
                      onClick={() => setFunFactOpen(false)}
                    >
                      {t('btnGotIt')}
                    </button>
                  </div>
                </div>
              )}

              <div className="result-summary">
                <p className="result-level">
                  {playKind === 'petualangan' && city
                    ? `${t('playPetualangan')} · ${formatCityCountry(city)}`
                    : `${t('levelTitle')}: ${levelLabel}`}
                </p>
                {offlineSession && (
                  <p className="offline-result-hint" role="status">
                    {t('offlineResultHint')}
                  </p>
                )}
                {lastSprintMs != null && lastSprintLen != null ? (
                  <>
                    <p className="result-score-line result-sprint-line">
                      <strong>
                        {t('sprintTimeLabel')}:{' '}
                        {(lastSprintMs / 1000).toFixed(1)}s
                      </strong>
                      <span>
                        {' '}
                        · {lastSprintLen} {t('sprintQuestions')}
                      </span>
                      {isNewRecord && (
                        <span> · {t('sprintNewRecord')}</span>
                      )}
                    </p>
                    {lastSprintBestMs != null && (
                      <p className="result-high">
                        {t('sprintBest')}: {(lastSprintBestMs / 1000).toFixed(1)}s
                        {isNewRecord
                          ? getLang() === 'en'
                            ? ' · new!'
                            : ' · baru!'
                          : ''}
                      </p>
                    )}
                    <p className="result-combo-note">{t('resultSprintHint')}</p>
                    <p className="result-combo-note">
                      {t('runMaxCombo')}: ×{lastMaxCombo}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="result-score-line">
                      <strong>
                        {t('score')} {lastScore}
                      </strong>
                      <span> · {lastGrade}</span>
                    </p>
                    <p className="result-combo-note">
                      {t('runMaxCombo')}: ×{lastMaxCombo}
                    </p>
                  </>
                )}
                {playKind === 'petualangan' && city && (
                  <p className="result-high">
                    {(() => {
                      const tgt = getEffectiveTargetScore(
                        city,
                        getActivePathMode()
                      );
                      return passedCity
                        ? getLang() === 'en'
                          ? `Target ${tgt} points in ${formatCityCountry(city)} reached${
                              nextCity
                                ? '. You can continue to the next city.'
                                : '.'
                            }`
                          : `Target ${tgt} poin ${formatCityCountry(city)} tercapai${
                              nextCity
                                ? ', kamu bisa lanjut ke kota berikut.'
                                : '.'
                            }`
                        : getLang() === 'en'
                          ? `Target ${tgt} · not reached yet. Try again!`
                          : `Target ${tgt} poin · belum tercapai. Coba lagi ya!`;
                    })()}
                    {isNewRecord
                      ? getLang() === 'en'
                        ? ' New record!'
                        : ' Rekor baru!'
                      : ''}
                  </p>
                )}

                {!regionCrossing && storyHypePrimary && (
                  <div className="result-first-clear" role="status">
                    <p className="result-first-clear-emoji" aria-hidden>
                      ⚔️
                    </p>
                    <p className="result-first-clear-text">{storyHypePrimary}</p>
                    {storyHypeSecondary ? (
                      <p className="result-first-clear-text result-first-clear-sec">
                        {storyHypeSecondary}
                      </p>
                    ) : null}
                  </div>
                )}

                {playKind === 'petualangan' &&
                  city &&
                  !passedCity &&
                  cityFailStreak >= 2 && (
                  <p className="result-fail-hint" role="status">
                    {t('failHintHarder')}
                  </p>
                )}

                {playKind !== 'petualangan' &&
                  !offlineSession &&
                  lastSprintMs == null && (
                  <p className="result-high">
                    {t('highScore')}: {lastHighScore}
                    {isNewRecord
                      ? getLang() === 'en'
                        ? ' · new!'
                        : ' · baru!'
                      : ''}
                  </p>
                )}
                {newBadges.length > 0 && (
                  <div className="result-funfact result-badges-new">
                    <p className="result-funfact-label">{t('newBadgesTitle')}</p>
                    <ul className="badge-new-list">
                      {newBadges.map((id) => {
                        const b = getBadgeDef(id);
                        if (!b) return null;
                        const title = getLang() === 'en' ? b.titleEn : b.titleId;
                        return (
                          <li key={id}>
                            {b.emoji} {title}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
                {/* Region unlock: result-region-story di atas */}

              </div>

              <div className="result-actions">
                {playKind === 'petualangan' &&
                  passedCity &&
                  regionCrossing &&
                  regionUnlockMsg &&
                  !milestoneInfo && (
                  <div className="result-region-story" role="status">
                    <p className="result-region-story-emoji" aria-hidden>
                      🗺️
                    </p>
                    <p className="result-region-story-text">{regionUnlockMsg}</p>
                    <p className="result-region-story-hint">
                      {getLang() === 'en'
                        ? 'Open the map to enter the new region.'
                        : 'Buka peta untuk memasuki region baru.'}
                    </p>
                  </div>
                )}
                {playKind === 'petualangan' &&
                  passedCity &&
                  nextCity &&
                  !regionCrossing && (
                  <button
                    type="button"
                    className="btn-primary btn-city-wrap"
                    onClick={handleContinueNextCity}
                  >
                    <CityCountryButtonLabel
                      prefix={t('continueCity')}
                      city={nextCity}
                    />
                  </button>
                )}
                {playKind === 'petualangan' &&
                  passedCity &&
                  regionCrossing && (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={handleBackToAdventureMap}
                  >
                    {getLang() === 'en' ? 'Return to the map' : 'Kembali ke peta'}
                  </button>
                )}
                <button
                  type="button"
                  className={`btn-primary${playKind === 'petualangan' && city ? ' btn-city-wrap' : ''}`}
                  onClick={handlePlayAgain}
                >
                  {playKind === 'petualangan' && city ? (
                    <CityCountryButtonLabel
                      prefix={
                        getLang() === 'en'
                          ? `${t('playAgain')} in`
                          : `${t('playAgain')} di`
                      }
                      city={city}
                    />
                  ) : (
                    t('playAgain')
                  )}
                </button>
                {playKind === 'petualangan' ? (
                  // Selesai region: cukup "Kembali ke peta" (primary di atas) — jangan dobel "pilih kota lain"
                  !regionCrossing ? (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={handleBackToAdventureMap}
                  >
                    {passedCity && nextCity
                      ? t('chooseOtherCity')
                      : t('backToMap')}
                  </button>
                  ) : null
                ) : (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={handleExitGame}
                  >
                    {t('backToPractice')}
                  </button>
                )}
                {!offlineSession && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => { if (!online) { setOfflineNavPopup(true); return; } setScreen('dojo'); }}
                  >
                    {t('seeProgress')}
                  </button>
                )}
              </div>
            </div>
          );
        })()}
      </main>

      {tutorialOpen && (
        <Tutorial
          fromSettings={tutorialFromSettings}
          isOnboardingIntro={onboardIntro}
          onClose={() => {
            setTutorialOpen(false);
            setOnboardIntro(false);
            if (!tutorialFromSettings) {
              updateProgress({ tutorialSeen: true });
            }
          }}
        />
      )}
      {onboardRedoOpen && (
        <div className="tutorial-overlay" role="dialog" aria-modal="true">
          <div className="tutorial-card">
            <p className="tutorial-emoji" aria-hidden>🥋</p>
            <h2 className="tutorial-title">{t('onboardRedoTitle')}</h2>
            <p className="tutorial-body">{t('onboardRedoBody')}</p>
            <div className="tutorial-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  declineOnboardingRedo();
                  setOnboardRedoOpen(false);
                }}
              >
                {t('onboardRedoNo')}
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  restartOnboarding();
                  setOnboardRedoOpen(false);
                  setOnboardIntro(true);
                  setTutorialFromSettings(false);
                  setTutorialOpen(true);
                }}
              >
                {t('onboardRedoYes')}
              </button>
            </div>
          </div>
        </div>
      )}
      {onboardToast ? (
        <div className="onboard-toast" role="status">
          {onboardToast}
        </div>
      ) : null}


      {showChrome && <Footer />}

      {travelOverlay && (
        <div
          className={`travel-overlay travel-overlay-${travelOverlay.phase}`}
          role="dialog"
          aria-modal="true"
          aria-label={t('continueCity')}
        >
          <div className="travel-overlay-inner">
            <AdventureMap
              fillViewport
              unlockedIds={
                loadProgress().adventureUnlocked?.length
                  ? loadProgress().adventureUnlocked
                  : ['jakarta']
              }
              wonIds={ADVENTURE_CITIES.filter((c) => {
                const hs = loadProgress().adventureHighScores?.[c.id] ?? 0;
                return hs >= c.targetScore;
              }).map((c) => c.id)}
              activeId={travelOverlay.toId}
              travelFromId={travelOverlay.fromId}
              travelToId={travelOverlay.toId}
              onTravelDone={handleTravelOverlayDone}
            />
          </div>
        </div>
      )}

      {/* Pola season: wallpaper ringan, tanpa salju (salju khusus kota rahasia nanti) */}
      {(seasonHas('natal') || seasonHas('imlek') || seasonHas('lebaran')) && (
        <div className="season-pattern-layer" aria-hidden="true" />
      )}

      {showBottomNav && (
        <BottomNav key={langTick} active={navActive} onChange={handleNav} offline={!online} />
      )}

      {offlineMidOpen && screen === 'game' && (
        <div
          className="offline-need-net-modal"
          role="dialog"
          aria-modal="true"
          onClick={() => setOfflineMidOpen(false)}
        >
          <div className="offline-need-net-box" onClick={(e) => e.stopPropagation()}>
            <p className="offline-need-net-title">{t('offlineMidTitle')}</p>
            <p className="offline-need-net-body">
              {playKind === 'petualangan'
                ? t('offlineMidBodyAdventure')
                : t('offlineMidBody')}
            </p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => setOfflineMidOpen(false)}
            >
              {t('offlineMidOk')}
            </button>
          </div>
        </div>
      )}

      {offlineNavPopup && (
        <div
          className="offline-need-net-modal"
          role="dialog"
          aria-modal="true"
          onClick={() => setOfflineNavPopup(false)}
        >
          <div className="offline-need-net-box" onClick={(e) => e.stopPropagation()}>
            <p className="offline-need-net-title">{t('offlineTitle')}</p>
            <p className="offline-need-net-body">{t('offlineProgressPopup')}</p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => setOfflineNavPopup(false)}
            >
              {t('offlinePopupOk')}
            </button>
          </div>
        </div>
      )}

      {secretDiscoverOpen && (
        <div
          className="offline-need-net-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="secret-discover-title"
          onClick={() => {
            setSecretDiscoverOpen(false);
            updateProgress({ secretDiscoverShown: true });
          }}
        >
          <div className="offline-need-net-box" onClick={(e) => e.stopPropagation()}>
            <p className="offline-need-net-title" id="secret-discover-title">
              {t('secretDiscoverTitle')}
            </p>
            <p className="offline-need-net-body">{t('secretDiscoverBody')}</p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setSecretDiscoverOpen(false);
                updateProgress({ secretDiscoverShown: true });
              }}
            >
              {t('secretUnlockedTitle')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
