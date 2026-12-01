/** Kungfu Math — Author: Lim Edmon · Full disclaimer: src/App.tsx */

import { useState, useEffect, useRef, useMemo } from 'react';
import {
  loadProgress,
  formatRecordDate,
  arenaLabel,
  inputModeLabel,
} from '../lib/storage';
import { LEVELS, getLevelById } from '../lib/levels';
import { getCharacterById } from '../lib/characters';
import {
  ADVENTURE_CITIES,
  ADVENTURE_DIFFICULTIES,
  ADVENTURE_REGIONS,
  getCityById,
  getCountryNameId,
  getCountryNameEn,
  resolveFocusCityId,
  isSecretPathUnlocked,
  getEffectiveTargetScore,
} from '../lib/adventure';
import { getActivePathMode } from '../lib/storage';
import type { ScoreRecord, PlayerProgress } from '../lib/types';
import { DEFAULT_PROGRESS } from '../lib/types';
import { t, getLang } from '../lib/i18n';
import { BADGE_DEFS } from '../lib/badges';

type DojoTab = 'level' | 'petualangan';

function tempoLabel(tempoId: string | undefined): string {
  if (!tempoId) return '';
  const d = ADVENTURE_DIFFICULTIES.find((x) => x.id === tempoId);
  if (!d) return tempoId;
  return getLang() === 'en' ? d.labelEn : d.labelId;
}

function formatRecordMeta(
  rec: ScoreRecord | undefined,
  kind: 'level' | 'adv',
  fallbackName: string
): string {
  if (!rec || rec.score <= 0) return '';
  const parts: string[] = [];
  const by = (rec.by || '').trim();
  if (by && by !== 'Pendekar') parts.push(by);
  else if (fallbackName) parts.push(fallbackName);
  const tgl = formatRecordDate(rec.at);
  if (tgl) parts.push(tgl);
  parts.push(inputModeLabel(rec.inputMode));
  parts.push(arenaLabel(rec.arena));
  if (kind === 'level' && rec.levelId) {
    const lv = getLevelById(rec.levelId as import('../lib/levels').DifficultyLevel);
    if (lv) {
      const lab = getLang() === 'en' ? lv.labelEn : lv.labelId;
      parts.push(`${t('lvPrefix')} ${lab}`);
    }
  }
  if (kind === 'adv' && rec.tempoId) {
    const tp = tempoLabel(rec.tempoId);
    if (tp) parts.push(`${t('tempoPrefix')} ${tp}`);
  }
  if (kind === 'adv' && rec.pathMode) {
    parts.push(
      rec.pathMode === 'anak' ? t('pathModeAnak') : t('pathModePendekar')
    );
  }
  return parts.join(' · ');
}

export default function Dojo({ offline = false }: { offline?: boolean } = {}) {
  const [badgesOpen, setBadgesOpen] = useState(false);
  const [comboOpen, setComboOpen] = useState(false);
  const [sprintOpen, setSprintOpen] = useState(false);
  let progress: PlayerProgress;
  try {
    progress = loadProgress();
  } catch (e) {
    console.error('Dojo loadProgress', e);
    progress = {
      ...DEFAULT_PROGRESS,
      highScores: { ...DEFAULT_PROGRESS.highScores },
      highScoreRecords: {},
      adventureHighScores: {},
      adventureScoreRecords: {},
      badges: [],
      adventureUnlocked: ['jakarta'],
    };
  }
  // Pastikan field wajib ada (data import / offline aneh)
  if (!progress || typeof progress !== 'object') {
    progress = { ...DEFAULT_PROGRESS, highScores: {}, badges: [], adventureUnlocked: ['jakarta'] };
  }
  if (!Array.isArray(progress.badges)) progress = { ...progress, badges: [] };
  if (!progress.highScores || typeof progress.highScores !== 'object') {
    progress = { ...progress, highScores: {} };
  }
  if (!progress.adventureHighScores || typeof progress.adventureHighScores !== 'object') {
    progress = { ...progress, adventureHighScores: {} };
  }
  if (!Array.isArray(progress.adventureUnlocked) || progress.adventureUnlocked.length === 0) {
    progress = { ...progress, adventureUnlocked: ['jakarta'] };
  }
  // Belum main / belum pilih: tampilkan Yu Jin (bukan Hong Yi warisan data lama)
  const preferredId =
    progress.totalGamesPlayed > 0 && progress.preferredCharacter
      ? progress.preferredCharacter
      : 'yu-jin';
  const character = getCharacterById(preferredId);
  const displayName =
    progress.playerName?.trim() || character?.name || t('playerDefault');

  const [tab, setTab] = useState<DojoTab>('level');
  const [openRegions, setOpenRegions] = useState<Record<string, boolean>>({});
  const regionListRef = useRef<HTMLDivElement>(null);

  const rows = LEVELS.map((lv) => {
    const rec = progress.highScoreRecords?.[lv.id];
    const score = rec?.score ?? progress.highScores[lv.id] ?? 0;
    return {
      id: lv.id,
      label: getLang() === 'en' ? lv.labelEn : lv.labelId,
      desc: getLang() === 'en' ? lv.descEn : lv.descId,
      score,
      meta: formatRecordMeta(rec, 'level', displayName),
    };
  });

  const bestOverall = rows.reduce((m, r) => Math.max(m, r.score), 0);

  const unlockedList = progress.adventureUnlocked?.length
    ? progress.adventureUnlocked
    : ['jakarta'];
  const unlockedCount = unlockedList.length;
  /** Fokus UI: kota terjauh terbuka (bukan terakhir diklik), kecuali jalur konten sudah tamat */
  const currentCity = getCityById(
    resolveFocusCityId(
      unlockedList,
      progress.adventureCityId,
      progress.adventureHighScores
    )
  );
  const pathM = getActivePathMode(progress);
  const passedCount = ADVENTURE_CITIES.filter((c) => {
    const hs = progress.adventureHighScores?.[c.id] ?? 0;
    // Lolos = tembus target jalur aktif (Anak atau Pendekar)
    return hs >= getEffectiveTargetScore(c, pathM);
  }).length;
  const bestAdventure = ADVENTURE_CITIES.reduce(
    (m, c) => Math.max(m, progress.adventureHighScores?.[c.id] ?? 0),
    0
  );

  /** Region aktif = region kota saat ini; next = region berikutnya jika ada kota terbuka di sana */
  const activeRegionId = currentCity.regionId;
  const regionsWithUnlock = useMemo(() => {
    const set = new Set<string>();
    unlockedList.forEach((id) => {
      const c = ADVENTURE_CITIES.find((x) => x.id === id);
      if (c) set.add(c.regionId);
    });
    set.add('id');
    return set;
  }, [unlockedList]);

  // Default buka: HANYA region aktif (user bisa buka manual region lain)
  useEffect(() => {
    if (tab !== 'petualangan') return;
    const init: Record<string, boolean> = {};
    ADVENTURE_REGIONS.forEach((r) => {
      init[r.id] = r.id === activeRegionId;
    });
    setOpenRegions(init);
  }, [tab, activeRegionId]);

  // Klik di luar list region → collapse semua kecuali region aktif
  useEffect(() => {
    if (tab !== 'petualangan') return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const el = regionListRef.current;
      if (!el) return;
      const target = e.target as Node;
      if (el.contains(target)) return;
      setOpenRegions((prev) => {
        const next = { ...prev };
        ADVENTURE_REGIONS.forEach((r) => {
          next[r.id] = r.id === activeRegionId;
        });
        return next;
      });
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
    };
  }, [tab, activeRegionId]);

  return (
    <div className="dojo-page">
      <header className="dojo-header">
        <h1>{t('dojoTitle')}</h1>
        <p className="dojo-sub">{t('dojoSub')}</p>
        {offline && (
          <p className="offline-dojo-note" role="status">{t('offlineNoRecord')}</p>
        )}
      </header>

      <section className="dojo-card dojo-hero">
        <div className="dojo-hero-avatar" aria-hidden>
          {character?.imageCloseSrc || character?.imageSrc ? (
            <img
              src={character.imageCloseSrc || character.imageSrc}
              alt=""
              className="dojo-hero-img"
              width={56}
              height={56}
            />
          ) : (
            <span className="dojo-hero-emoji">{character?.emoji ?? '🥋'}</span>
          )}
        </div>
        <div>
          <p className="dojo-hero-name">{displayName}</p>
          <p className="dojo-hero-meta">
            {progress.totalGamesPlayed} {t('gamesPlayed')} · {t('practiceRecord')}{' '}
            <strong>{bestOverall}</strong>
          </p>
          <p className="dojo-hero-meta dojo-hero-adv">
            {t('adventureProgress')}: {passedCount}/{ADVENTURE_CITIES.length} {t('citiesCleared')} ·
            {t('position')} <strong>{getLang() === 'en' ? currentCity.nameEn : currentCity.nameId}</strong>
          </p>
        </div>
      </section>


      <section className="dojo-stats-card" aria-label="Streak">
        <h3 className="dojo-section-title">{t('streakTitle')}</h3>
        {(progress.dailyStreak || 0) > 0 ? (
          <p className="dojo-streak-line">
            🔥 <strong>{progress.dailyStreak}</strong> {t('streakDays')}
          </p>
        ) : (
          <p className="settings-note">{t('streakNone')}</p>
        )}
      </section>

      <section className="dojo-stats-card" aria-label="Combo records">
        <button
          type="button"
          className="dojo-collapse-btn"
          onClick={() => setComboOpen((v) => !v)}
          aria-expanded={comboOpen}
        >
          <h3 className="dojo-section-title dojo-collapse-row">
            <span>{t('recordsTitle')}</span>
            <span className="dojo-collapse-hint">
              {comboOpen ? '▴' : '▾'}
            </span>
          </h3>
        </button>
        {comboOpen && (
          <ul className="dojo-record-list">
            <li>
              {t('maxComboPractice')}: <strong>×{progress.maxComboPractice || 0}</strong>
            </li>
            <li>
              {t('maxComboAdventure')}: <strong>×{progress.maxComboAdventure || 0}</strong>
            </li>
            <li>
              {t('perfectCityStreakLabel')}:{' '}
              <strong>{progress.perfectCityStreak || 0}</strong>
            </li>
          </ul>
        )}
      </section>

      <section className="dojo-stats-card" aria-label="Sprint records">
        <button
          type="button"
          className="dojo-collapse-btn"
          onClick={() => setSprintOpen((v) => !v)}
          aria-expanded={sprintOpen}
        >
          <h3 className="dojo-section-title dojo-collapse-row">
            <span>{t('sprintBestSection')}</span>
            <span className="dojo-collapse-hint">
              {sprintOpen ? '▴' : '▾'}
            </span>
          </h3>
        </button>
        {sprintOpen && (
          <ul className="dojo-record-list">
            {(() => {
              const best = progress.sprintBestMs || {};
              const metaAll = progress.sprintBestMeta || {};
              // Satu rekor per kategori (5 / 10 / 20) — waktu terbaik + mode
              const byLen: Record<string, number> = {};
              const byLenSrcKey: Record<string, string> = {};
              Object.entries(best).forEach(([key, ms]) => {
                if (typeof ms !== 'number' || ms <= 0) return;
                const parts = key.split('|');
                const lenPart = parts.length >= 2 ? parts[1] : parts[0];
                const n = Number(lenPart);
                if (n !== 5 && n !== 10 && n !== 20) return;
                const k = String(n);
                if (byLen[k] == null || ms < byLen[k]) {
                  byLen[k] = ms;
                  byLenSrcKey[k] = key;
                }
              });
              const lens = Object.keys(byLen).sort(
                (a, b) => Number(a) - Number(b)
              );
              if (lens.length === 0) {
                return (
                  <li className="settings-note">{t('sprintBestEmpty')}</li>
                );
              }
              return lens.map((len) => {
                const sec = (byLen[len] / 1000).toFixed(1);
                // meta tersimpan, atau pulihkan dari key lama level|len|arena|mode
                let raw = metaAll[len] || '';
                if (!raw || raw.split('|').length < 3) {
                  const src = byLenSrcKey[len] || '';
                  const sp = src.split('|');
                  if (sp.length >= 4) {
                    raw = `${sp[0]}|${sp[2]}|${sp[3]}`;
                  }
                }
                const mp = raw.split('|');
                let metaLabel = '';
                if (mp.length >= 3 && mp[0]) {
                  const levelId = mp[0];
                  const arena = (mp[1] || 'static') as
                    | 'static'
                    | 'agility'
                    | 'pass';
                  const mode = (mp[2] || 'slice') as 'slice' | 'tap';
                  try {
                    const lv = getLevelById(
                      levelId as import('../lib/levels').DifficultyLevel
                    );
                    const levelName =
                      getLang() === 'en' ? lv.labelEn : lv.labelId;
                    metaLabel = [
                      levelName,
                      arenaLabel(arena),
                      inputModeLabel(mode),
                    ]
                      .filter(Boolean)
                      .join(' · ');
                  } catch {
                    metaLabel = '';
                  }
                }
                return (
                  <li key={len} className="dojo-sprint-row">
                    <span className="dojo-sprint-left">
                      {t('sprintBestN').replace('{n}', len)}:{' '}
                      <strong>{sec}s</strong>
                    </span>
                    {metaLabel ? (
                      <span className="dojo-sprint-meta" title={metaLabel}>
                        ({metaLabel})
                      </span>
                    ) : null}
                  </li>
                );
              });
            })()}
          </ul>
        )}
      </section>

      <section className="dojo-stats-card" aria-label="Badges">
        <button
          type="button"
          className="dojo-collapse-btn"
          onClick={() => setBadgesOpen((v) => !v)}
          aria-expanded={badgesOpen}
        >
          <h3 className="dojo-section-title dojo-collapse-row">
            <span>{t('badgesTitle')}</span>
            <span className="dojo-collapse-hint">
              {badgesOpen ? t('badgesToggleHide') : t('badgesToggle')}
              {' '}
              {badgesOpen ? '▴' : '▾'}
            </span>
          </h3>
        </button>
        {badgesOpen && (
          <>
            <ul className="badge-grid">
              {BADGE_DEFS.filter((b) => {
                if (b.id === 'region_sea') return false;
                // Medali kutub: sembunyikan total sampai Jalur Misteri terbuka
                if (b.id === 'polar_greatest_explorer') {
                  return isSecretPathUnlocked(progress.adventureUnlocked);
                }
                return true;
              }).map((b) => {
                const unlocked = (progress.badges || []).includes(b.id);
                const title = getLang() === 'en' ? b.titleEn : b.titleId;
                const desc = getLang() === 'en' ? b.descEn : b.descId;
                return (
                  <li
                    key={b.id}
                    className={`badge-item ${unlocked ? '' : 'locked'}`}
                    title={desc}
                  >
                    <span className="badge-emoji">{unlocked ? b.emoji : '🔒'}</span>
                    <span className="badge-title">{title}</span>
                  </li>
                );
              })}
            </ul>
            {(progress.badges || []).length === 0 && (
              <p className="settings-note">{t('badgesEmpty')}</p>
            )}
          </>
        )}
      </section>

      <div className="dojo-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'level'}
          className={`dojo-tab ${tab === 'level' ? 'active' : ''}`}
          onClick={() => setTab('level')}
        >
          {t('tabPerLevel')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'petualangan'}
          className={`dojo-tab ${tab === 'petualangan' ? 'active' : ''}`}
          onClick={() => setTab('petualangan')}
        >
          {t('tabAdventure')}
        </button>
      </div>

      {tab === 'level' && (
        <section className="dojo-section">
          <ul className="dojo-score-list">
            {rows.map((r) => (
              <li key={r.id} className="dojo-score-row">
                <div>
                  <span className="dojo-score-label">{r.label}</span>
                  <span className="dojo-score-desc">{r.desc}</span>
                  {r.meta ? (
                    <span className="dojo-score-meta">{r.meta}</span>
                  ) : null}
                </div>
                <span className="dojo-score-value">
                  {r.score > 0 ? r.score : '—'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {tab === 'petualangan' && (
        <section className="dojo-section">
          <p className="dojo-adv-summary">
            {t('citiesOpen')} {unlockedCount} {t('citiesUnit')} · {t('bestAdventure')}{' '}
            <strong>{bestAdventure > 0 ? bestAdventure : '—'}</strong>
          </p>
          <div className="dojo-region-list" ref={regionListRef}>
            {ADVENTURE_REGIONS.map((reg) => {
              // Jalur Misteri: sembunyikan total sampai terbuka (bukan sekadar "terkunci")
              if (reg.id === 'secret-polar' && !regionsWithUnlock.has(reg.id)) {
                return null;
              }
              const cities = ADVENTURE_CITIES.filter((c) => c.regionId === reg.id);
              if (!cities.length) return null;
              const regionUnlocked = regionsWithUnlock.has(reg.id);
              const open = !!openRegions[reg.id];
              const label =
                getLang() === 'en' ? reg.labelEn : reg.labelId;
              const openCount = cities.filter(
                (c) => c.id === 'jakarta' || unlockedList.includes(c.id)
              ).length;
              const clearedCount = cities.filter((c) => {
                const rec = progress.adventureScoreRecords?.[c.id];
                const hs =
                  rec?.score ?? progress.adventureHighScores?.[c.id] ?? 0;
                return hs >= c.targetScore;
              }).length;
              const regionAllClear =
                regionUnlocked &&
                cities.length > 0 &&
                clearedCount >= cities.length;
              // 🔒 terkunci · 📌 sedang jalan · ✅ semua kota lolos
              const regionIcon = !regionUnlocked
                ? '🔒'
                : regionAllClear
                  ? '✅'
                  : '📌';
              // Region terkunci: hanya nama region, tidak bocorkan daftar kota
              if (!regionUnlocked) {
                return (
                  <div key={reg.id} className="dojo-region is-locked is-secret">
                    <div
                      className="dojo-region-head dojo-region-locked-only"
                      aria-disabled="true"
                    >
                      <span>
                        {regionIcon} {label}
                      </span>
                      <span className="dojo-region-meta">{t('locked')}</span>
                    </div>
                  </div>
                );
              }
              return (
                <div
                  key={reg.id}
                  className={`dojo-region ${regionAllClear ? 'is-complete' : 'is-progress'}`}
                >
                  <button
                    type="button"
                    className="dojo-region-head"
                    aria-expanded={open}
                    onClick={() =>
                      setOpenRegions((prev) => ({
                        ...prev,
                        [reg.id]: !prev[reg.id],
                      }))
                    }
                  >
                    <span>
                      {regionIcon} {open ? '▾' : '▸'} {label}
                    </span>
                    <span className="dojo-region-meta">
                      {openCount}/{cities.length}
                      {regionAllClear ? ' · ✅' : ''}
                    </span>
                  </button>
                  {open && (
                    <ul className="dojo-score-list dojo-region-body">
                      {cities.map((c) => {
                        const i = ADVENTURE_CITIES.findIndex((x) => x.id === c.id);
                        const unlocked =
                          c.id === 'jakarta' || unlockedList.includes(c.id);
                        const rec = progress.adventureScoreRecords?.[c.id];
                        const hs =
                          rec?.score ??
                          progress.adventureHighScores?.[c.id] ??
                          0;
                        const passed = hs >= c.targetScore;
                        const country =
                          getLang() === 'en'
                            ? getCountryNameEn(c.countryId)
                            : getCountryNameId(c.countryId);
                        const isCurrent = c.id === currentCity.id;
                        const meta = formatRecordMeta(rec, 'adv', displayName);
                        return (
                          <li
                            key={c.id}
                            className={`dojo-score-row ${isCurrent ? 'dojo-row-current' : ''}`}
                          >
                            <div>
                              <span className="dojo-score-label">
                                {passed ? '✅' : unlocked ? '📌' : '🔒'}{' '}
                                {i + 1}.{' '}
                                {getLang() === 'en' ? c.nameEn : c.nameId}
                                {isCurrent ? ` · ${t('nowHere')}` : ''}
                              </span>
                              <span className="dojo-score-desc">
                                {country} · {t('target')} {c.targetScore}
                                {!unlocked
                                  ? ` · ${t('locked')}`
                                  : passed
                                    ? ` · ${t('cleared')}`
                                    : ''}
                              </span>
                              {meta ? (
                                <span className="dojo-score-meta">{meta}</span>
                              ) : null}
                            </div>
                            <span className="dojo-score-value">
                              {hs > 0 ? hs : '—'}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      
    </div>
  );
}
