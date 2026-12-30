import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Plus, Search, Sparkles, X } from 'lucide-react';
import {
  CURATED_ONBOARDING_ARTISTS,
  ONBOARDING_LANGUAGES,
  ONBOARDING_MOODS,
} from '../data/curatedArtists';
import { fetchCatalogArtists } from '../utils/musicApi';
import {
  FollowedArtistItem,
  UserPreferences,
  syncFollowedArtistsInDb,
  upsertUserPreferencesInDb,
} from '../utils/supabaseClient';
import { clearRecommendationCache } from '../utils/recommendationFeedback';

interface OnboardingModalProps {
  isOpen: boolean;
  userId: string;
  mode?: 'onboarding' | 'edit';
  initialPreferences?: UserPreferences;
  initialFollowedArtists?: FollowedArtistItem[];
  onClose?: () => void;
  onComplete: (result: {
    preferences: UserPreferences;
    followedArtists: FollowedArtistItem[];
  }) => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  userId,
  mode = 'onboarding',
  initialPreferences,
  initialFollowedArtists,
  onClose,
  onComplete,
}) => {
  const isEdit = mode === 'edit';
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>(['hindi', 'english']);
  const [selectedArtists, setSelectedArtists] = useState<FollowedArtistItem[]>([]);
  const [selectedMoods, setSelectedMoods] = useState<string[]>([]);
  const [artistQuery, setArtistQuery] = useState('');
  const [searchedArtists, setSearchedArtists] = useState<FollowedArtistItem[]>([]);
  const [catalogArtists, setCatalogArtists] = useState<FollowedArtistItem[]>([]);
  const [searchingArtists, setSearchingArtists] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    setStep(1);
    setArtistQuery('');
    setSearchedArtists([]);
    setErrorMsg(null);
    const langs =
      initialPreferences?.preferredLanguages && initialPreferences.preferredLanguages.length > 0
        ? initialPreferences.preferredLanguages.map((l) => l.toLowerCase())
        : ['hindi', 'english'];
    setSelectedLanguages(Array.from(new Set(langs)));
    setSelectedMoods(
      Array.isArray(initialPreferences?.preferredMoods)
        ? initialPreferences.preferredMoods.map((m) => m.toLowerCase())
        : []
    );
    setSelectedArtists(
      Array.isArray(initialFollowedArtists) ? [...initialFollowedArtists] : []
    );
  }, [isOpen, initialPreferences, initialFollowedArtists]);

  useEffect(() => {
    if (!isOpen || step !== 2) return;
    let cancelled = false;
    const primaryLang = selectedLanguages[0] || 'hindi';
    fetchCatalogArtists(`${primaryLang} popular`, 12)
      .then((res) => {
        if (cancelled || !Array.isArray(res)) return;
        setCatalogArtists(
          res
            .filter((a) => a?.id && a?.name && !String(a.coverUrl || '').includes('artist-default-'))
            .map((a) => ({
              id: String(a.id),
              name: String(a.name),
              coverUrl: String(a.coverUrl || ''),
              role: 'Artist',
            }))
        );
      })
      .catch(() => {
        // Ignore network errors and keep curated grid
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, step, selectedLanguages]);

  useEffect(() => {
    if (!isOpen || step !== 2) return;
    const q = artistQuery.trim();
    if (!q) {
      setSearchedArtists([]);
      setSearchingArtists(false);
      return;
    }
    setSearchingArtists(true);
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetchCatalogArtists(q, 12);
        if (cancelled) return;
        const qLower = q.toLowerCase();
        const curatedMatches: FollowedArtistItem[] = CURATED_ONBOARDING_ARTISTS.filter((a) =>
          a.name.toLowerCase().includes(qLower)
        ).map((a) => ({ id: a.id, name: a.name, coverUrl: a.coverUrl, role: 'Artist' }));

        const seen = new Set<string>();
        const combined: FollowedArtistItem[] = [];
        for (const item of [...curatedMatches, ...res]) {
          if (!item?.id || seen.has(item.id)) continue;
          seen.add(item.id);
          combined.push({
            id: String(item.id),
            name: String(item.name),
            coverUrl: String(item.coverUrl || ''),
            role: 'Artist',
          });
        }
        setSearchedArtists(combined);
      } catch {
        if (!cancelled) setSearchedArtists([]);
      } finally {
        if (!cancelled) setSearchingArtists(false);
      }
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [artistQuery, isOpen, step]);

  const orderedCuratedArtists = useMemo(() => {
    const langSet = new Set(selectedLanguages);
    const matches = CURATED_ONBOARDING_ARTISTS.filter((a) =>
      a.languages.some((l) => langSet.has(l))
    );
    const rest = CURATED_ONBOARDING_ARTISTS.filter(
      (a) => !a.languages.some((l) => langSet.has(l))
    );
    const baseList = [
      ...selectedArtists.filter((sa) => !CURATED_ONBOARDING_ARTISTS.some((ca) => ca.id === sa.id)),
      ...matches,
      ...rest,
      ...catalogArtists,
    ];
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const merged: FollowedArtistItem[] = [];
    for (const a of baseList) {
      const id = String(a?.id || '');
      const nameKey = String(a?.name || '').trim().toLowerCase();
      if (!id || !nameKey || seenIds.has(id) || seenNames.has(nameKey)) continue;
      seenIds.add(id);
      seenNames.add(nameKey);
      merged.push({
        id,
        name: String(a.name),
        coverUrl: String(a.coverUrl || ''),
        role: 'Artist',
      });
    }
    return merged;
  }, [selectedLanguages, selectedArtists, catalogArtists]);

  const displayedArtists: FollowedArtistItem[] = artistQuery.trim()
    ? searchedArtists
    : orderedCuratedArtists;

  const selectedArtistIds = useMemo(
    () => new Set(selectedArtists.map((a) => a.id)),
    [selectedArtists]
  );

  if (!isOpen) return null;

  const toggleLanguage = (langId: string) => {
    setErrorMsg(null);
    setSelectedLanguages((prev) =>
      prev.includes(langId) ? prev.filter((l) => l !== langId) : [...prev, langId]
    );
  };

  const toggleArtist = (art: FollowedArtistItem) => {
    setErrorMsg(null);
    setSelectedArtists((prev) =>
      prev.some((a) => a.id === art.id)
        ? prev.filter((a) => a.id !== art.id)
        : [...prev, art]
    );
  };

  const toggleMood = (moodId: string) => {
    setErrorMsg(null);
    setSelectedMoods((prev) =>
      prev.includes(moodId) ? prev.filter((m) => m !== moodId) : [...prev, moodId]
    );
  };

  const handleNext = () => {
    if (step === 1) {
      if (selectedLanguages.length === 0) {
        setErrorMsg('Please select at least 1 language.');
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!isEdit && selectedArtists.length < 3) {
        setErrorMsg('Please choose at least 3 artists to personalize your feed.');
        return;
      }
      setStep(3);
    }
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setErrorMsg(null);
    const prefs: UserPreferences = {
      preferredLanguages:
        selectedLanguages.length > 0 ? selectedLanguages : ['hindi', 'english'],
      preferredMoods: selectedMoods,
      onboardingCompleted: true,
      updatedAt: new Date().toISOString(),
    };
    try {
      const [prefOk, artistOk] = await Promise.all([
        upsertUserPreferencesInDb(userId, prefs),
        syncFollowedArtistsInDb(userId, selectedArtists),
      ]);
      if (!prefOk && !artistOk) {
        setErrorMsg('Could not sync to cloud right now; saved locally.');
      }
      clearRecommendationCache();
      onComplete({ preferences: prefs, followedArtists: selectedArtists });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save preferences.');
    } finally {
      setSaving(false);
    }
  };

  const handleSkipForNow = async () => {
    if (isEdit) {
      onClose?.();
      return;
    }
    if (saving) return;
    setSaving(true);
    setErrorMsg(null);
    const defaultPrefs: UserPreferences = {
      preferredLanguages:
        selectedLanguages.length > 0 ? selectedLanguages : ['hindi', 'english'],
      preferredMoods: selectedMoods,
      onboardingCompleted: true,
      updatedAt: new Date().toISOString(),
    };
    try {
      await upsertUserPreferencesInDb(userId, defaultPrefs);
      if (selectedArtists.length > 0) {
        await syncFollowedArtistsInDb(userId, selectedArtists);
      }
      clearRecommendationCache();
      onComplete({
        preferences: defaultPrefs,
        followedArtists: selectedArtists.length > 0 ? selectedArtists : initialFollowedArtists || [],
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[125] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 pt-[max(0.75rem,var(--tm-safe-top))] pb-[max(0.75rem,var(--tm-safe-bottom))]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? 'Edit Music Taste' : 'Personalize Travel Moods'}
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#121212] border border-white/15 text-white shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 pt-5 pb-3.5 border-b border-white/10 shrink-0 bg-gradient-to-b from-[#1e3226]/55 to-[#121212]">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#1ed760] whitespace-nowrap">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isEdit ? 'Edit Music Taste' : 'Personalize'} • Step {step} of 3
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                {step === 1 && 'Which languages do you listen to?'}
                {step === 2 && 'Pick 3 or more artists you love'}
                {step === 3 && 'Choose your go-to music moods'}
              </h2>
              <p className="text-xs text-[#b3b3b3]">
                {step === 1 && 'We will tailor your Home shelves and auto-queue around your selected languages.'}
                {step === 2 &&
                  `${selectedArtists.length} selected${!isEdit ? ' (min 3)' : ''} • Follow artists for new releases & personalized mixes.`}
                {step === 3 && 'Optional — helps tune your Made For You & morning/night recommendations.'}
              </p>
            </div>
            {isEdit ? (
              onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close edit taste"
                  className="px-2.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white/85 flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={handleSkipForNow}
                disabled={saving}
                aria-label="Skip for now"
                className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white/85 cursor-pointer shrink-0 disabled:opacity-50"
              >
                Skip for now
              </button>
            )}
          </div>

          {/* Progress Bar */}
          <div className="grid grid-cols-3 gap-1.5 pt-3.5">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className={`h-1 rounded-full transition-colors ${
                  step >= idx ? 'bg-[#1ed760]' : 'bg-white/15'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {step === 1 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {ONBOARDING_LANGUAGES.map((lang) => {
                const active = selectedLanguages.includes(lang.id);
                return (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => toggleLanguage(lang.id)}
                    className={`relative p-3.5 rounded-xl border text-left transition-all cursor-pointer active:scale-[0.98] ${
                      active
                        ? 'bg-[#1ed760]/15 border-[#1ed760] text-white shadow-md shadow-[#1ed760]/10'
                        : 'bg-[#1c1c1c] border-white/10 text-white/85 hover:bg-[#242424] hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm">{lang.label}</span>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-xs ${
                          active ? 'bg-[#1ed760] text-black' : 'bg-white/10 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </span>
                    </div>
                    <p className="text-xs text-[#b3b3b3] mt-1">{lang.nativeLabel}</p>
                  </button>
                );
              })}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 text-[#b3b3b3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={artistQuery}
                  onChange={(e) => setArtistQuery(e.target.value)}
                  placeholder="Search more artists (e.g. Sidhu Moose Wala, Shreya Ghoshal)..."
                  className="w-full pl-10 pr-9 py-2.5 rounded-full bg-[#242424] border border-white/15 focus:border-[#1ed760] outline-none text-sm text-white placeholder-[#8e8e8e]"
                />
                {artistQuery && (
                  <button
                    type="button"
                    onClick={() => setArtistQuery('')}
                    aria-label="Clear artist search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#b3b3b3] hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {searchingArtists ? (
                <p className="text-xs text-[#b3b3b3] py-6 text-center">Searching artists...</p>
              ) : displayedArtists.length === 0 ? (
                <p className="text-xs text-[#b3b3b3] py-6 text-center">
                  No matching artists found. Try another name.
                </p>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                  {displayedArtists.map((art) => {
                    const active = selectedArtistIds.has(art.id);
                    return (
                      <button
                        key={`ob-art-${art.id}`}
                        type="button"
                        onClick={() => toggleArtist(art)}
                        className="flex flex-col items-center text-center group cursor-pointer active:scale-95 transition-transform"
                      >
                        <div
                          className={`relative w-20 h-20 sm:w-24 sm:h-24 rounded-full p-0.5 transition-all ${
                            active
                              ? 'ring-2 ring-[#1ed760] bg-[#1ed760]/20'
                              : 'ring-1 ring-white/15 bg-[#282828] group-hover:ring-white/40'
                          }`}
                        >
                          <img
                            src={
                              art.coverUrl && !art.coverUrl.includes('artist-default-')
                                ? art.coverUrl
                                : `https://ui-avatars.com/api/?name=${encodeURIComponent(art.name)}&background=1db954&color=000&size=256`
                            }
                            alt={art.name}
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(art.name)}&background=1db954&color=000&size=256`;
                            }}
                            className="w-full h-full rounded-full object-cover"
                          />
                          <span
                            className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold transition-colors ${
                              active
                                ? 'bg-[#1ed760] text-black'
                                : 'bg-white/10 text-white/75 group-hover:bg-white/20'
                            }`}
                          >
                            {active ? (
                              <>
                                <Check className="w-2.5 h-2.5 stroke-[3]" />
                                <span>Following</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-2.5 h-2.5 stroke-[2.5]" />
                                <span>Follow</span>
                              </>
                            )}
                          </span>
                        </div>
                        <span
                          className={`mt-1.5 text-xs font-semibold line-clamp-2 leading-tight ${
                            active ? 'text-[#1ed760]' : 'text-white'
                          }`}
                        >
                          {art.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="flex flex-wrap gap-2.5">
              {ONBOARDING_MOODS.map((m) => {
                const active = selectedMoods.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleMood(m.id)}
                    className={`px-4 py-2.5 rounded-full text-sm font-bold border transition-all cursor-pointer flex items-center gap-2 ${
                      active
                        ? 'bg-[#1ed760] border-[#1ed760] text-black shadow-md'
                        : 'bg-[#1f1f1f] border-white/15 text-white hover:bg-[#2a2a2a]'
                    }`}
                  >
                    {active && <Check className="w-4 h-4 stroke-[3]" />}
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {errorMsg && (
            <p className="text-xs font-medium text-amber-300 bg-amber-500/10 border border-amber-400/25 rounded-lg px-3 py-2">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-white/10 bg-[#181818] flex items-center justify-between gap-3 shrink-0">
          {step > 1 ? (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setStep((s) => (s === 3 ? 2 : 1));
                }}
                className="px-4 py-2 rounded-full border border-white/25 hover:border-white text-xs sm:text-sm font-bold text-white cursor-pointer"
              >
                Back
              </button>
              {!isEdit && (
                <button
                  type="button"
                  onClick={handleSkipForNow}
                  disabled={saving}
                  className="text-xs text-[#b3b3b3] hover:text-white underline underline-offset-4 cursor-pointer"
                >
                  Skip for now
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <span className="text-xs text-[#b3b3b3]">
                {selectedLanguages.length} language{selectedLanguages.length === 1 ? '' : 's'} selected
              </span>
              {!isEdit && (
                <button
                  type="button"
                  onClick={handleSkipForNow}
                  disabled={saving}
                  className="text-xs text-[#b3b3b3] hover:text-white underline underline-offset-4 cursor-pointer"
                >
                  Skip for now
                </button>
              )}
            </div>
          )}

          {step < 3 ? (
            <button
              type="button"
              onClick={handleNext}
              disabled={step === 2 && !isEdit && selectedArtists.length < 3}
              className="px-6 py-2.5 rounded-full bg-[#1ed760] hover:scale-[1.02] text-black text-xs sm:text-sm font-extrabold cursor-pointer transition-transform disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {step === 2 && !isEdit && selectedArtists.length < 3
                ? `Select ${3 - selectedArtists.length} more`
                : 'Next'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-7 py-2.5 rounded-full bg-[#1ed760] hover:scale-[1.02] text-black text-xs sm:text-sm font-extrabold flex items-center gap-2 cursor-pointer transition-transform disabled:opacity-50"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isEdit ? 'Save Music Taste' : 'Start Listening'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
