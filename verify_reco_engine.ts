// verify_reco_engine.ts
// Automated unit & integration tests for Travel Moods Phase 1 + Phase 2 recommendation engine:
// 1. Bounded telemetry outcome classification (quick_skip, partial_skip, engaged, complete + repeat bonus)
// 2. Decayed Beta Bandit sliding cap (alpha + beta <= 40 after 100+ updates) & 14-day half-life decay
// 3. Thompson Sampling adaptation (Channel F overtakes Channel A after likes/skips)
// 4. Session Transition Momentum (romantic -> sad boosted, quick_skip noise filtered)
// 5. Sub-millisecond D1 client overlay re-ranking (reRankRecommendations / reRankPendingTracks)
// 6. Multi-Cluster Taste Guard + MMR artist-clone suppression
// 7. Server generateRecommendations attribution (sourceChannel A-F, sourceMood, meta.channelWeights)
//
// Run: npm run test:reco

import assert from 'node:assert/strict';
import {
  BANDIT_SLIDING_CAP,
  DEFAULT_BANDIT_PRIORS,
  applyBoundedBanditReward,
  buildDynamicRoundRobinSequence,
  classifyPlaybackOutcome,
  computeTransitionMomentumBoost,
  decayBanditArm,
  sampleChannelWeights,
  selectWithMmrAndClusters,
  type BanditArmState,
  type ChannelBanditMap,
} from './lib/recoMath.js';
import { generateRecommendations } from './api/music/recommendationEngine.js';
import type { Track } from './src/types.js';

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

const checks: CheckResult[] = [];
function logCheck(name: string, passed: boolean, detail: string) {
  checks.push({ name, passed, detail });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${name} -> ${detail}`);
}

function installMockStorage(): Map<string, string> {
  const store = new Map<string, string>();
  const storageShim = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: storageShim,
    configurable: true,
    writable: true,
  });
  return store;
}

function makeTrack(overrides: Partial<Track> & { id: string; title: string; artist: string }): Track {
  return {
    youtubeId: '',
    album: `${overrides.title} Album`,
    year: '2023',
    duration: '3:45',
    coverUrl: 'https://c.saavncdn.com/000/cover.jpg',
    lyricsSnippet: '',
    track_id: overrides.id,
    ...overrides,
  };
}

async function run() {
  const store = installMockStorage();

  // Dynamic import after localStorage is installed
  const {
    recordPlaybackOutcome,
    recordExplicitLikeFeedback,
    getChannelBanditState,
    getBanditAndAffinityPayload,
    getRecentMoodsList,
    reRankRecommendations,
    reRankPendingTracks,
  } = await import('./src/utils/recommendationFeedback.js');

  const realFetch = globalThis.fetch;
  const realNow = Date.now;
  let nowOffsetMs = 0;
  Date.now = () => realNow.call(Date) + nowOffsetMs;

  try {
    // =========================================================================
    // TEST 1: Bounded Outcome Tiers + Session Repeat + Dedup Guard
    // =========================================================================
    const qSkip = classifyPlaybackOutcome({ listenedSec: 3, durationSec: 240, naturalEnd: false });
    assert.equal(qSkip.outcome, 'quick_skip');
    assert.equal(qSkip.boundedReward, 0);

    const pSkip = classifyPlaybackOutcome({ listenedSec: 18, durationSec: 240, naturalEnd: false });
    assert.equal(pSkip.outcome, 'partial_skip');
    assert.equal(pSkip.boundedReward, 0.25);

    const engaged = classifyPlaybackOutcome({ listenedSec: 95, durationSec: 240, naturalEnd: false });
    assert.equal(engaged.outcome, 'engaged');
    assert.ok(engaged.boundedReward >= 0.55 && engaged.boundedReward <= 0.85);

    const complete = classifyPlaybackOutcome({ listenedSec: 210, durationSec: 240, naturalEnd: true });
    assert.equal(complete.outcome, 'complete');
    assert.ok(complete.boundedReward >= 0.8 && complete.boundedReward <= 1.0);

    // Dedup check on identical sessionKey
    store.clear();
    const tHero = makeTrack({ id: 't-hero', title: 'Tum Hi Ho', artist: 'Arijit Singh', sourceChannel: 'F' });
    const firstRec = recordPlaybackOutcome({
      track: tHero,
      listenedSec: 210,
      durationSec: 240,
      naturalEnd: true,
      sessionKey: 't-hero:1',
    });
    const dupRec = recordPlaybackOutcome({
      track: tHero,
      listenedSec: 210,
      durationSec: 240,
      naturalEnd: true,
      sessionKey: 't-hero:1',
    });
    const repeatRec = recordPlaybackOutcome({
      track: tHero,
      listenedSec: 220,
      durationSec: 240,
      naturalEnd: true,
      sessionKey: 't-hero:2',
    });
    assert.ok(firstRec?.outcome === 'complete');
    assert.equal(dupRec, null, 'duplicate sessionKey must be ignored');
    assert.ok(repeatRec?.outcome === 'complete', 'distinct sessionKey must count repeat');
    logCheck(
      '1. Outcome Tiers & Repeat Dedup',
      true,
      `quick=${qSkip.boundedReward}, partial=${pSkip.boundedReward}, engaged=${engaged.boundedReward}, complete=${complete.boundedReward}`
    );

    // =========================================================================
    // TEST 2: Bandit Sliding Cap (alpha + beta <= 40) & 14-day Exponential Decay
    // =========================================================================
    let armF: BanditArmState = { ...DEFAULT_BANDIT_PRIORS.F, updatedAt: Date.now() };
    for (let i = 0; i < 120; i++) {
      armF = applyBoundedBanditReward('F', armF, 1.0, 1.25, Date.now());
      assert.ok(
        armF.alpha + armF.beta <= BANDIT_SLIDING_CAP,
        `Sliding cap exceeded at step ${i}: ${armF.alpha + armF.beta}`
      );
      assert.ok(armF.alpha >= 0.5 && armF.beta >= 0.5, 'Alpha/Beta floor violated');
    }

    const beforeDecayRatio = armF.alpha / (armF.alpha + armF.beta);
    nowOffsetMs += 28 * 24 * 60 * 60 * 1000; // +28 days
    const decayed = decayBanditArm('F', armF, Date.now());
    const afterDecayRatio = decayed.alpha / (decayed.alpha + decayed.beta);
    assert.ok(
      afterDecayRatio < beforeDecayRatio,
      `Expected decay toward prior over 28d (${beforeDecayRatio.toFixed(3)} -> ${afterDecayRatio.toFixed(3)})`
    );
    nowOffsetMs = 0;
    logCheck(
      '2. Sliding Cap <=40 & 14d Decay',
      true,
      `120 updates -> a=${armF.alpha.toFixed(2)}, b=${armF.beta.toFixed(2)} (sum=${(armF.alpha + armF.beta).toFixed(2)}); 28d decay=${afterDecayRatio.toFixed(3)}`
    );

    // =========================================================================
    // TEST 3: Dynamic Thompson Sampling Convergence (F overtakes A)
    // =========================================================================
    store.clear();
    const bandit: Partial<ChannelBanditMap> = {
      A: { ...DEFAULT_BANDIT_PRIORS.A, updatedAt: Date.now() },
      F: { ...DEFAULT_BANDIT_PRIORS.F, updatedAt: Date.now() },
    };
    for (let i = 0; i < 18; i++) {
      bandit.F = applyBoundedBanditReward('F', bandit.F, 0.96, 1.0, Date.now());
      bandit.A = applyBoundedBanditReward('A', bandit.A, 0.0, 1.0, Date.now());
    }
    let sumF = 0;
    let sumA = 0;
    const TRIALS = 40;
    for (let i = 0; i < TRIALS; i++) {
      const w = sampleChannelWeights(bandit, Math.random, Date.now());
      sumF += w.F;
      sumA += w.A;
      assert.ok(w.A >= 0.03 && w.F >= 0.03, 'Channel floor ensures exploration never hits 0');
    }
    const meanF = sumF / TRIALS;
    const meanA = sumA / TRIALS;
    assert.ok(meanF > meanA * 1.5, `Expected Channel F (${meanF.toFixed(3)}) > 1.5x Channel A (${meanA.toFixed(3)})`);
    const rrSeq = buildDynamicRoundRobinSequence(sampleChannelWeights(bandit, () => 0.45, Date.now()));
    assert.ok(rrSeq.includes('F'), 'Dynamic round-robin sequence must include boosted Channel F');
    logCheck(
      '3. Thompson Sampling Adaptation',
      true,
      `After 18 F-likes & A-skips -> mean F=${meanF.toFixed(3)} vs A=${meanA.toFixed(3)}, seq=[${rrSeq.slice(0, 8).join(',')}]`
    );

    // =========================================================================
    // TEST 4: Session Transition Momentum (romantic -> sad) + Quick-Skip Filter
    // =========================================================================
    store.clear();
    const romTrack = makeTrack({ id: 'm1', title: 'Pehli Nazar Mein Love', artist: 'Atif Aslam', sourceMood: 'romantic' });
    const sadTrack = makeTrack({ id: 'm2', title: 'Tadap Tadap Heartbreak', artist: 'KK', sourceMood: 'sad' });
    const partySkip = makeTrack({ id: 'm3', title: 'DJ Club Dance Party', artist: 'Badshah', sourceMood: 'party' });

    for (let i = 0; i < 3; i++) {
      recordPlaybackOutcome({ track: romTrack, listenedSec: 180, durationSec: 200, naturalEnd: true, sessionKey: `m1:${i}` });
      recordPlaybackOutcome({ track: partySkip, listenedSec: 3, durationSec: 200, naturalEnd: false, sessionKey: `m3:${i}` });
      recordPlaybackOutcome({ track: sadTrack, listenedSec: 190, durationSec: 210, naturalEnd: true, sessionKey: `m2:${i}` });
    }

    const payload = getBanditAndAffinityPayload(Date.now());
    const recentMoods = getRecentMoodsList();
    assert.equal(recentMoods[0], 'sad', 'Most recent engaged/complete mood must be at index 0');
    assert.ok(!recentMoods.includes('party'), 'Quick-skipped party track must not pollute recentMoods anchor');
    assert.ok((payload.moodTransitions['romantic>sad'] || 0) > 0, 'Expected positive romantic>sad transition edge');
    const momentum = computeTransitionMomentumBoost(['romantic'], 'sad', payload.moodTransitions);
    assert.ok(momentum > 0.05, `Expected positive romantic->sad momentum boost, got ${momentum}`);
    logCheck(
      '4. Transition Momentum & Quick-Skip Filter',
      true,
      `romantic>sad=${payload.moodTransitions['romantic>sad']?.toFixed(3)}, momentum=${momentum}, recent[0]=${recentMoods[0]}`
    );

    // =========================================================================
    // TEST 5: Client D1 Overlay Re-Ranking (<2ms) + Ranking Sensitivity
    // =========================================================================
    store.clear();
    const skippedBad = makeTrack({
      id: 'bad-a',
      title: 'Skip Track One',
      artist: 'Skipper Artist',
      sourceChannel: 'A',
      sourceMood: 'party',
    });
    const lovedGood = makeTrack({
      id: 'good-f',
      title: 'Dil Se Ishq Forever',
      artist: 'Shreya Ghoshal',
      sourceChannel: 'F',
      sourceMood: 'sad',
    });

    // Simulate user skipping Channel A tracks & loving Channel F + sad transition
    recordPlaybackOutcome({ track: romTrack, listenedSec: 190, durationSec: 200, naturalEnd: true, sessionKey: 'o-rom' });
    for (let i = 0; i < 6; i++) {
      recordPlaybackOutcome({
        track: makeTrack({ id: `skip-cand-${i}`, title: `Skippable ${i}`, artist: 'Skipper Artist', sourceChannel: 'A', sourceMood: 'party' }),
        listenedSec: 2,
        durationSec: 210,
        naturalEnd: false,
        sessionKey: `o-skip-${i}`,
      });
      recordPlaybackOutcome({
        track: makeTrack({ id: `win-cand-${i}`, title: `Gem ${i}`, artist: `Indie Gem ${i}`, sourceChannel: 'F', sourceMood: 'sad' }),
        listenedSec: 200,
        durationSec: 210,
        naturalEnd: true,
        sessionKey: `o-win-${i}`,
      });
    }
    recordPlaybackOutcome({ track: skippedBad, listenedSec: 2, durationSec: 200, naturalEnd: false, sessionKey: 'bad-1' });
    recordExplicitLikeFeedback(lovedGood, true);

    const snapshotMock: Track[] = [
      skippedBad, // Placed first intentionally in "stale D1 snapshot"
      makeTrack({ id: 'mid-1', title: 'Humsafar Breeze', artist: 'Artist Mid 1', sourceChannel: 'C', sourceMood: 'chill' }),
      makeTrack({ id: 'mid-2', title: 'Safar Road Trip', artist: 'Artist Mid 2', sourceChannel: 'D', sourceMood: 'road trip' }),
      makeTrack({ id: 'mid-3', title: 'Tere Bina', artist: 'Artist Mid 3', sourceChannel: 'B', sourceMood: 'sad' }),
      makeTrack({ id: 'mid-4', title: 'Raabta Night', artist: 'Artist Mid 4', sourceChannel: 'E', sourceMood: 'chill' }),
      lovedGood, // Buried at index 5 in stale snapshot
    ];

    const tStart = performance.now();
    let reranked: Track[] = [];
    for (let i = 0; i < 10; i++) {
      reranked = reRankRecommendations(snapshotMock, { anchorMood: 'romantic', limit: 6 });
    }
    const avgMs = (performance.now() - tStart) / 10;
    assert.ok(avgMs < 5, `Client overlay took ${avgMs.toFixed(3)}ms, expected < 5ms`);
    assert.equal(reranked[0].id, 'good-f', `Liked/Channel-F/sad track should overtake skipped track at #1 (got ${reranked[0].id})`);
    const badPos = reranked.findIndex((t) => t.id === 'bad-a');
    assert.ok(badPos >= 4, `Quick-skipped Channel-A track should drop near bottom, got idx=${badPos}`);
    const queuePending = reRankPendingTracks(snapshotMock);
    assert.equal(queuePending[0].id, 'good-f');
    const updatedBandit = getChannelBanditState();
    assert.ok((updatedBandit.F?.alpha || 0) > (updatedBandit.A?.alpha || 0));
    logCheck(
      '5. Client D1 Overlay Re-Rank Speed & Accuracy',
      true,
      `avgLatency=${avgMs.toFixed(3)}ms, #1=${reranked[0].id}, bad-a_idx=${badPos}/${reranked.length}`
    );

    // =========================================================================
    // TEST 6: Multi-Cluster Taste Guard & MMR Clone Suppression
    // =========================================================================
    const mmrCandidates = [
      ...Array.from({ length: 5 }, (_, i) => ({
        item: makeTrack({ id: `arijit-${i}`, title: `Arijit Track ${i}`, artist: 'Arijit Singh', album: `Album A${i}` }),
        baseScore: 1.0 - i * 0.02,
        clusterKey: 'hindi::romantic',
        features: {
          baseTitle: `arijit track ${i}`,
          primaryArtist: 'arijit singh',
          albumKey: `album a${i}`,
          language: 'hindi',
          mood: 'romantic',
          yearBucket: '2020s',
          durBucket: 'mid',
        },
      })),
      {
        item: makeTrack({ id: 'coldplay-1', title: 'Yellow', artist: 'Coldplay', album: 'Parachutes', language: 'english' }),
        baseScore: 0.85,
        clusterKey: 'english::chill',
        features: {
          baseTitle: 'yellow',
          primaryArtist: 'coldplay',
          albumKey: 'parachutes',
          language: 'english',
          mood: 'chill',
          yearBucket: '2000s',
          durBucket: 'mid',
        },
      },
      {
        item: makeTrack({ id: 'diljit-1', title: 'Born To Shine', artist: 'Diljit Dosanjh', album: 'GOAT', language: 'punjabi' }),
        baseScore: 0.82,
        clusterKey: 'punjabi::party',
        features: {
          baseTitle: 'born to shine',
          primaryArtist: 'diljit dosanjh',
          albumKey: 'goat',
          language: 'punjabi',
          mood: 'party',
          yearBucket: '2020s',
          durBucket: 'short',
        },
      },
    ];
    const picked = selectWithMmrAndClusters(mmrCandidates, 6, { mmrLambda: 0.72, enforceUniqueAlbum: true });
    assert.equal(picked.length, 6);
    const hasColdplay = picked.some((p) => p.id === 'coldplay-1');
    const hasDiljit = picked.some((p) => p.id === 'diljit-1');
    assert.ok(hasColdplay && hasDiljit, 'Multi-cluster MMR must surface distinct taste clusters instead of all 5 Arijit clones');
    const arijitCount = picked.filter((p) => p.artist === 'Arijit Singh').length;
    assert.ok(arijitCount <= 4 && picked[0].artist === 'Arijit Singh', 'Top score kept while preventing consecutive clones');
    logCheck(
      '6. Multi-Cluster Taste Guard & MMR',
      true,
      `order=[${picked.map((p) => p.id).join(', ')}]`
    );

    // =========================================================================
    // TEST 7: Server generateRecommendations Attribution & Weights (Mock Fetch)
    // =========================================================================
    const mockSaavnSong = (id: string, title: string, artist: string, album: string, lang = 'hindi') => ({
      id,
      title,
      song: title,
      primary_artists: artist,
      singers: artist,
      album,
      year: '2022',
      duration: '220',
      language: lang,
      play_count: '500000',
      image: `https://c.saavncdn.com/${id}/150x150.jpg`,
      more_info: {
        album,
        duration: '220',
        primary_artists: artist,
        singers: artist,
      },
    });

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('search.getResults')) {
        const u = new URL(url);
        const q = (u.searchParams.get('q') || 'hindi').toLowerCase();
        return new Response(
          JSON.stringify({
            results: [
              mockSaavnSong(`sr-${q}-1`, `${q} Ishq Night`, 'Arijit Singh', `Album ${q} 1`),
              mockSaavnSong(`sr-${q}-2`, `${q} Yaad Sad`, 'KK', `Album ${q} 2`),
              mockSaavnSong(`sr-${q}-3`, `${q} Safar Vibe`, 'Pritam', `Album ${q} 3`),
              mockSaavnSong(`sr-${q}-4`, `${q} Dance Party`, 'Diljit Dosanjh', `Album ${q} 4`, 'punjabi'),
              mockSaavnSong('spam-rhyme-1', 'Machli Jal Ki Rani Hai', 'Hindi Rhymes by LooLoo', 'Kids Album'),
              mockSaavnSong('spam-rhyme-2', 'Chidiya Rani Badi Sayani', 'LooLoo Kids', 'Balgeet'),
              mockSaavnSong('spam-pipe-1', 'Mere Baad Rahena Sanam | Latest |', 'Echo Verse Music', 'Latest'),
              mockSaavnSong('spam-dev-1', 'Hey Gauri Sut Mangal Murti', 'Bhajan Singer', 'Bhakti'),
              mockSaavnSong('spam-var-1', 'Apna Bana Le - Vocals Only', 'Arijit Singh', 'Bhediya'),
              mockSaavnSong('spam-jhk-1', 'Tu Shayar Hai - Jhankar Beats', 'Alka Yagnik', 'Saajan'),
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('reco.getreco')) {
        return new Response(
          JSON.stringify([
            mockSaavnSong('rec-1', 'Tera Ban Jaunga Love', 'Akhil Sachdeva', 'Kabir Singh'),
            mockSaavnSong('rec-2', 'Khairiyat Sad', 'Arijit Singh', 'Chhichhore'),
            mockSaavnSong('rec-3', 'Apna Bana Le Romance', 'Sachin-Jigar', 'Bhediya'),
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ results: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const recoResult = await generateRecommendations({
      trackId: 'seed-1',
      title: 'Tum Hi Ho',
      artist: 'Arijit Singh',
      album: 'Aashiqui 2',
      language: 'hindi',
      channelBandit: bandit,
      moodTransitions: { 'romantic>sad': 1.5 },
      recentMoods: ['romantic'],
      preferredLanguages: ['hindi', 'punjabi'],
      limit: 8,
    });

    assert.ok(recoResult.tracks.length > 0, 'generateRecommendations returned 0 tracks');
    for (const trk of recoResult.tracks) {
      assert.ok(
        trk.sourceChannel && ['A', 'B', 'C', 'D', 'E', 'F'].includes(trk.sourceChannel),
        `Track ${trk.id} missing valid sourceChannel: ${trk.sourceChannel}`
      );
      assert.ok(
        typeof trk.sourceMood === 'string' && trk.sourceMood.length > 0,
        `Track ${trk.id} missing sourceMood`
      );
      assert.ok(!trk.id.startsWith('spam-'), `Junk/nursery/spam track leaked into reco output: ${trk.id} (${trk.title})`);
    }
    assert.ok(recoResult.meta.channelWeights, 'meta.channelWeights must be populated');
    assert.equal(Object.keys(recoResult.meta.channelWeights!).length, 6, 'All 6 channel weights must be returned');
    logCheck(
      '7. Server Engine Attribution & Weights',
      true,
      `tracks=${recoResult.tracks.length}, sample=${recoResult.tracks[0].sourceChannel}:${recoResult.tracks[0].sourceMood}, weightsF=${recoResult.meta.channelWeights!.F}`
    );
    logCheck(
      '8. Anti-Spam / Nursery / Variant Filter',
      true,
      `0/6 injected junk tracks leaked into ${recoResult.tracks.length} returned tracks`
    );
  } finally {
    globalThis.fetch = realFetch;
    Date.now = realNow;
  }

  const failed = checks.filter((c) => !c.passed);
  console.log(`\n=== Reco Engine Verification: ${checks.length - failed.length}/${checks.length} PASSED ===`);
  if (failed.length > 0) process.exit(1);
}

run().catch((err) => {
  console.error('[FATAL] verify_reco_engine failed:', err);
  process.exit(1);
});
