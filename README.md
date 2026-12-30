<div align="center">

# 🎵 Travel Moods

**A personal music player and road-trip mood radio, built as an installable web app and a native Android app with a custom Media3 audio engine.**

[![Live](https://img.shields.io/badge/Live-travel--moods.pages.dev-1DB954?style=for-the-badge)](https://travel-moods.pages.dev)
[![Download APK](https://img.shields.io/badge/Android-Download%20APK-3DDC84?style=for-the-badge&logo=android&logoColor=white)](https://github.com/akramiyi/travel-moods/releases/latest)

![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Capacitor](https://img.shields.io/badge/Capacitor-9-119EFF?style=flat-square&logo=capacitor&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres-3ECF8E?style=flat-square&logo=supabase&logoColor=white)
![Android](https://img.shields.io/badge/Android-8.0%2B-3DDC84?style=flat-square&logo=android&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-Installable-5A0FC8?style=flat-square)

</div>

---

## Table of Contents

- [About](#about)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Native Android Engine](#native-android-engine)
- [Recommendation Engine](#recommendation-engine)
- [Screenshots](#screenshots)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [API Reference](#api-reference)
- [Database](#database)
- [Routes](#routes)
- [Project Structure](#project-structure)
- [Testing and CI](#testing-and-ci)
- [Deployment](#deployment)
- [Roadmap](#roadmap)
- [Music Sources and Legal Notice](#music-sources-and-legal-notice)
- [Acknowledgements](#acknowledgements)
- [Author](#author)

---

## About

Travel Moods combines two experiences in one app:

- **Music**: a library-style player with search, playlists, artist pages, synced lyrics, looping video art, personalised recommendations and social profiles.
- **Moods**: a full-screen road-trip radio with scenic, auto-rotating wallpapers.

It runs as a **web PWA** and as a **native Android app** (Android 8.0+). The Android build uses a custom foreground audio service on Media3 / ExoPlayer, so playback keeps going with the screen locked, survives network switches and responds correctly to phone calls and headset events.

---

## Features

### Music and library

- **Search**: debounced autocomplete for songs, artists and queries, voice search (Web Speech on the web, the system recogniser on Android), recent searches and a Browse All grid
- **Library**: Liked Songs, custom playlists (create, rename, custom cover upload, public or private), filter chips, list/grid toggle and a sort sheet (recents, recently added, alphabetical, creator)
- **Playlist import and export** as JSON or text, plus sharing through WhatsApp or a link
- **Artist pages** with top tracks, sequential playback, pagination and a follow button
- **Now Playing**: dominant-colour gradient backgrounds, muted looping video art with a poster fallback, **time-synced lyrics** with tap-to-seek, and an offline Devanagari-to-Hinglish transliteration toggle
- **Mobile navigation**: a five-tab bottom bar (Home, Search, Your Library, Unlimited, Create) with a Create sheet
- **Tools page**: storage manager, battery and data-saver shortcuts, in-app update checker and a troubleshooting guide

### Personalisation and social

- **Accounts**: email/password and Google sign-in (PKCE), instant cached sessions and unique `@username` handles
- **Onboarding**: choose languages, at least three favourite artists and moods; editable at any time and synced across devices
- **Personalised shelves**: "From artists you follow" and "Made for you" on Home
- **Public profiles** at `/@username`, user follows, live "now playing" status and a friends activity feed

### Moods mode

- Full-screen road-trip radio with crossfading wallpapers
- **AI Mood Mix**: a Gemini-assisted query turns a mood into a YouTube-based playlist, with a curated fallback

### Playback

- **Three-tier audio pipeline** that degrades gracefully: native Media3 service → native audio plugin → HTML5 audio with a Web Audio 3-band equaliser
- **Android home-screen widget** with play/pause and next
- **Sleep timer** with a 20-second fade-out, crossfade and equaliser presets

### Admin

- Admin-only dashboard with a usage overview (restricted to the admin account)

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| UI | React 19, TypeScript 5.8, Motion, Lucide icons |
| Styling | Tailwind CSS 4 |
| Build | Vite 6, `vite-plugin-pwa`, esbuild |
| Mobile | Capacitor 9, Java 21, Media3 / ExoPlayer 1.11, Gradle 9, AGP 9 |
| Native plugins | `@capgo/capacitor-native-audio`, `@capgo/capacitor-media-session`, `@capacitor/app`, `@capacitor/browser` (patched with `patch-package`) |
| Backend (BaaS) | Supabase: Auth, Postgres with RLS, Storage |
| API layer | Framework-agnostic `Request → Response` handlers served by Cloudflare Pages Functions, Vercel functions or the Vite dev server |
| AI | Google Gemini (`gemini-2.5-flash`) and the YouTube Data API v3 |
| Hosting and CI | Cloudflare Pages, GitHub Actions, GitHub Releases |

---

## Architecture

### System Architecture

```mermaid
flowchart TB
    subgraph Clients["Clients"]
        WEB["Web / PWA<br/>React 19 SPA"]
        APK["Android app<br/>Capacitor 9 + Media3"]
    end

    subgraph Edge["Hosting and API"]
        CFP["Cloudflare Pages<br/>static SPA + Pages Functions"]
        VER["Vercel functions<br/>alternative deployment"]
        LIB["Shared handlers<br/>api/_lib"]
    end

    subgraph SBX["Supabase"]
        AUTH["Auth: email + Google PKCE"]
        DB[("Postgres + RLS")]
        STO["Storage: playlist-covers"]
    end

    subgraph EXT["Third-party services"]
        MUS["Music catalog APIs"]
        LRC["LRCLIB lyrics"]
        ITU["iTunes Search<br/>video art and previews"]
        AI["Gemini + YouTube Data API<br/>Mood Mix"]
        PIN["Pinterest RSS<br/>wallpapers"]
    end

    GH["GitHub Actions<br/>and Releases"]

    WEB --> CFP
    APK -- "Bundled assets, API passthrough" --> CFP
    CFP --> LIB
    VER --> LIB
    LIB --> MUS
    LIB --> LRC
    LIB --> ITU
    LIB --> AI
    LIB --> PIN
    WEB -- "Sign in, playlists, follows" --> AUTH
    WEB --> DB
    WEB --> STO
    APK --> AUTH
    APK --> DB
    GH -. "Build and publish APK" .-> APK
```

### Main User Flow

```mermaid
sequenceDiagram
    actor U as Listener
    participant S as React SPA
    participant SB as Supabase
    participant A as Edge API
    participant P as Player

    U->>S: Open the app
    S->>SB: Restore session, load preferences and follows
    SB-->>S: onboarding_completed flag
    S->>U: Show onboarding on first login
    U->>S: Pick languages, artists and moods
    S->>SB: Save preferences and artist follows
    S->>A: GET search, catalog, recommendations
    A-->>S: Home shelves
    U->>S: Tap a track
    S->>A: GET resolve
    A-->>S: Playable stream URL
    S->>P: Queue and play
    P-->>U: Audio
    S->>A: Recommendations, lyrics, video art
    S->>SB: Update listening activity
    Note over P,A: With the screen locked, the Android service tops up the queue itself
```

### Data Model

```mermaid
erDiagram
    AUTH_USERS ||--o{ LIKED_SONGS : "likes"
    AUTH_USERS ||--o{ PLAYLISTS : "owns"
    PLAYLISTS ||--o{ PLAYLIST_TRACKS : "contains"
    AUTH_USERS ||--o{ PLAYLIST_TRACKS : "adds"
    AUTH_USERS ||--|| USERNAMES : "has handle"
    AUTH_USERS ||--|| USER_PREFERENCES : "has taste"
    AUTH_USERS ||--o{ USER_ARTIST_FOLLOWS : "follows artists"
    AUTH_USERS ||--|| USER_ACTIVITY : "live status"
    AUTH_USERS ||--o{ USER_FOLLOWS : "follows users"

    LIKED_SONGS {
        uuid id PK
        uuid user_id FK
        text track_id
        jsonb track_data
        timestamptz created_at
    }
    PLAYLISTS {
        uuid id PK
        uuid user_id FK
        text name
        text description
        text cover_url
        boolean is_private
        timestamptz created_at
    }
    PLAYLIST_TRACKS {
        uuid id PK
        uuid playlist_id FK
        uuid user_id FK
        text track_id
        jsonb track_data
        timestamptz added_at
    }
    USERNAMES {
        uuid user_id PK
        text username UK
    }
    USER_PREFERENCES {
        uuid user_id PK
        array preferred_languages
        array preferred_moods
        boolean onboarding_completed
        timestamptz updated_at
    }
    USER_ARTIST_FOLLOWS {
        uuid id PK
        uuid user_id FK
        text artist_id
        text artist_name
        text artist_image
        timestamptz followed_at
    }
    USER_ACTIVITY {
        uuid user_id PK
        jsonb current_track
        boolean is_playing
        float position_sec
        jsonb recent_tracks
        timestamptz updated_at
    }
    USER_FOLLOWS {
        uuid follower_id PK
        uuid following_id PK
        text following_username
        timestamptz created_at
    }
```

### Background Pipelines

```mermaid
flowchart LR
    subgraph DEV["Android in-device workers"]
        Q["NativeQueueService<br/>ExoPlayer queue"]
        TOP["Top-up thread"]
        API1["Edge API"]
        NET["Network callback"]
        OFF["Offline store<br/>2 worker threads"]
        IDX["Offline index<br/>and progress notification"]

        Q -- "Fewer than 10 tracks left" --> TOP
        TOP -- "Recommendations and resolve" --> API1
        API1 --> Q
        NET -- "Wi-Fi or cellular switch" --> Q
        OFF --> IDX
    end

    subgraph CI["GitHub Actions"]
        PUSH["Push to main"] --> BUILD["Install, patch check,<br/>vite build, cap sync"]
        BUILD --> GRADLE["Gradle assembleDebug"]
        GRADLE --> REL["Upload artifact, move latest tag,<br/>publish GitHub Release"]
    end

    REL -. "Version check" .-> UPD["In-app update checker"]
```

---

## Native Android Engine

The Android build replaces the browser audio stack with a native service (`NativeQueueService.java`):

- **Foreground media service** on Media3 / ExoPlayer with a media notification, `START_STICKY` and a partial wake lock plus Wi-Fi lock, so playback survives screen-off
- **Resilient networking**: custom load-error policy with five retries and exponential backoff, a connectivity callback that rebuffers seamlessly when switching between Wi-Fi and cellular, and tuned load control
- **Audio focus and calls**: pauses on incoming calls and resumes afterwards, ducks for transient interruptions, and never auto-resumes after permanent focus loss or a headset disconnect
- **Self-sustaining queue**: tops up the queue natively when fewer than ten tracks remain, even if the WebView is frozen
- **Sound**: hardware Equalizer, BassBoost and Virtualizer presets, crossfade ramping and a sleep timer with fade-out
- **Smooth seeking**: scrubbing mode driven from a custom slider
- **Home-screen widget** and an **offline track store** with progress notifications
- **Patched plugin**: `patch-package` applies fixes for a null-activity crash, listener leaks and out-of-bounds seeks in the upstream audio plugin

---

## Recommendation Engine

A hybrid, multi-channel recall pipeline (`recommendationEngine.ts`):

| Channel | Source |
| --- | --- |
| A | Same and followed artists (highest weight) |
| B | Catalogue suggestions and co-occurrence |
| C | Preferred language, mood and time-of-day context |
| D | Trending |
| E | Year and language |
| F | Discovery |

Candidates are scored with a boost for followed artists and collaborations, **time-decayed skip and like feedback** (exponential decay, 30-day scale), a time-of-day mood adjustment, and filters for remixes, lo-fi variants and unsuitable durations. Results are interleaved round-robin so the same artist never plays more than twice in a row.

---

## Screenshots

> Add your screenshots to `docs/screenshots/` and update the paths below.

| Home (mobile) | Now Playing |
| --- | --- |
| ![Home](docs/screenshots/home.png) | ![Now Playing](docs/screenshots/now-playing.png) |

| Onboarding | Android Widget |
| --- | --- |
| ![Onboarding](docs/screenshots/onboarding.png) | ![Widget](docs/screenshots/widget.png) |

---

## Getting Started

### Prerequisites

- Node.js 22+
- For the Android app: JDK 21 and the Android SDK (API 37), with `ANDROID_HOME` set
- Optional accounts, only for the matching features: a [Supabase](https://supabase.com) project, a Google Cloud key for the YouTube Data API, a [Gemini](https://ai.google.dev) key and a [Jamendo](https://developer.jamendo.com) client ID

### Run the web app

```bash
git clone https://github.com/akramiyi/travel-moods.git
cd travel-moods
npm install              # also applies patches via postinstall
cp .env.example .env.local
npm run dev              # http://localhost:3000
```

### Build

```bash
npm run lint             # TypeScript type check (tsc --noEmit)
npm run build            # production web + PWA bundle in dist/
npm run preview          # preview the static build
```

### Build the Android app

```bash
npx cap sync android
cd android
./gradlew assembleDebug lintDebug --no-daemon     # .\gradlew.bat on Windows
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

---

## Environment Variables

> Never commit `.env` files. Anything prefixed with `VITE_` is bundled into the browser.

### Frontend and Android build

| Variable | Description |
| --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Your Supabase project (required for your own deployment) |
| `VITE_APP_URL` | Canonical app origin used for links and Capacitor |
| `VITE_API_BASE_URL` | Optional override for the `/api` base URL |
| `VITE_STREAM_PROXY_URL` | Optional dedicated stream proxy URL |
| `CAPACITOR_SERVER_URL` | Hostname the Android WebView uses |
| `DISABLE_HMR` | Set to `true` to disable Vite hot reload |

### API layer (Cloudflare Pages / Vercel / dev server)

| Variable | Description |
| --- | --- |
| `YOUTUBE_API_KEY` | Required for the Mood Mix endpoint |
| `GEMINI_API_KEY` | Optional, improves Mood Mix queries |
| `PINTEREST_BOARD_URL` | Public board used for Moods wallpapers |
| `JAMENDO_CLIENT_ID` | Optional, enables Jamendo tracks |
| `ALLOWED_AUDIO_HOSTS` | Extra HTTPS hosts permitted by the stream proxy |
| `SAAVN_API_BASE`, `MUSIC_SEARCH_API_BASE`, `MUSIC_RESOLVE_API_BASE` | Optional catalogue mirror overrides |
| `CANVAS_API_BASE` | Optional external video-art lookup service |

---

## API Reference

All routes are served identically by Cloudflare Pages Functions, Vercel functions and the Vite dev middleware.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/music/search` | Search tracks and artists, scored and de-duplicated |
| GET | `/api/music/resolve` | Resolve a track ID to a playable stream URL, with fallbacks |
| GET | `/api/music/catalog` | Albums, playlists, artists and suggestions |
| GET | `/api/music/tracks` | Royalty-free tracks and trending lists |
| GET | `/api/music/lyrics` | Time-synced and plain lyrics, cached for five minutes |
| GET | `/api/music/canvas` | Looping video art for a track, with a bounded cache |
| GET, POST | `/api/music/recommendations` | Hybrid recommendation engine |
| GET, HEAD | `/api/music/stream` | Range-aware audio proxy restricted to an allow-list of hosts |
| GET | `/api/pinterest-board` | Cached wallpaper URLs from a public board feed |
| POST | `/api/mood-playlist` | AI Mood Mix: 15 tracks, cached for 24 hours |

---

## Database

Supabase Postgres with Row Level Security. Writes are always scoped to the signed-in user (`auth.uid() = user_id`).

| Table | Purpose |
| --- | --- |
| `liked_songs` | Liked tracks per user |
| `playlists`, `playlist_tracks` | Playlists with privacy flag and their tracks |
| `usernames` | Unique `@username` handles |
| `user_preferences` | Languages, moods and onboarding state |
| `user_artist_follows` | Followed artists |
| `user_follows` | User-to-user follows |
| `user_activity` | Live listening status |

Also used: the public `playlist-covers` storage bucket and the `get_admin_library_summary` RPC.

> The SQL for these objects is being moved into `supabase/migrations/`. Until then, recreate the tables from the structure in the data model diagram and enable RLS with owner-scoped write policies.

---

## Routes

| Route | Screen | Access |
| --- | --- | --- |
| `/`, `/music` | Music home | Public |
| `/moods` | Road-trip radio | Public |
| `/search`, `/search/<query>` | Search and browse | Public |
| `/collection` | Your Library | Sign-in needed to sync |
| `/collection/tracks` | Liked Songs | Sign-in |
| `/collection/downloaded` | Offline tracks | Public |
| `/playlist/<id>` | Playlist detail | Owner for edits, public for shared |
| `/album/<id>`, `/artist/<id>` | Album and artist views | Public (follow needs sign-in) |
| `/recents` | Recently played | Public |
| `/profile` | Your profile and taste | Signed in |
| `/@<username>` | Public profile | Public |
| `/tools`, `/premium` | Features and Tools | Public |

Android entry points: `MainActivity` (launcher and OAuth deep link `com.travelmoods.app://auth-callback`), `NativeQueueService` (media service) and `TravelMoodsWidgetProvider` (home-screen widget).

---

## Project Structure

```
travel-moods/
├── .github/workflows/        # APK build and release pipeline
├── android/                  # Capacitor Android project and native audio engine
│   └── app/src/              # Media3 service, plugin, offline store, widget
├── api/                      # Serverless handlers
│   ├── _lib/                 # Framework-agnostic handlers and services
│   └── music/                # Vercel endpoints and recommendation engine
├── functions/                # Cloudflare Pages Functions (catch-all /api)
├── patches/                  # patch-package patches
├── public/                   # Static assets, robots.txt
├── src/
│   ├── components/           # Music pages, players, modals, onboarding
│   ├── data/                 # Curated artists and fallback lists
│   └── utils/                # Supabase client, native bridge, recommendation cache
├── capacitor.config.ts
├── vercel.json
└── vite.config.ts            # Dev server with unified /api middleware
```

---

## Testing and CI

- **Type safety**: `npm run lint` runs the TypeScript compiler in no-emit mode
- **Security Suite** ([scripts/security-test.ts](scripts/security-test.ts)): verifies XSS, SQLi + D1 integrity, admin auth bypass, tampered JWTs, path traversal, 10 KB payload bounds, evil origin blocking, CORS header omission, and WAF rate limiting against `https://travelmoods.sbs` (`TARGET_URL=...` to override):
  ```bash
  npm run test:security
  ```
- **Circuit Breaker & D1 Failover** ([verify_circuit_breaker.ts](verify_circuit_breaker.ts)): mocks 5 consecutive JioSaavn failures (`OPEN`), asserts 0 upstream calls during open state, time-travels `+45s` (`HALF_OPEN -> CLOSED`), and verifies live compute fallback when D1 throws:
  ```bash
  npm run test:circuit
  ```
- **Backend Load Test** ([scripts/load-test.js](scripts/load-test.js)) & **Circuit Load Probe** ([scripts/circuit-test.js](scripts/circuit-test.js)): k6 workload mix (40% search, 30% resolve, 20% tracks, 10% recommendations; default 100 VUs × 5m, p95 < 1500 ms, error rate < 1%, cache hit rate report). Supports both `TARGET_URL` and `K6_TARGET`, plus `K6_VUS` / `K6_DURATION`. Requires [k6](https://k6.io/):
  ```bash
  npm run test:load
  # Smoke run (supports either TARGET_URL or K6_TARGET):
  $env:TARGET_URL="https://travelmoods.sbs"; $env:K6_VUS="10"; $env:K6_DURATION="30s"; npm run test:load
  # Separate circuit breaker overload probe (against failing-upstream mock server):
  $env:MOCK_TARGET_URL="http://127.0.0.1:8788"; npm run test:load:circuit
  ```
- **Playwright E2E User Journey** ([tests/e2e/user-journey.spec.ts](tests/e2e/user-journey.spec.ts)): signup + 3-step onboarding, search -> play -> seek -> next, like -> playlist + toast, and offline mode:
  ```bash
  npm i -D @playwright/test && npx playwright install chromium
  npm run test:e2e
  ```
- **Android**: `lintDebug` runs in CI and a JUnit scaffold is in place
- **CI/CD**: `.github/workflows/android-apk.yml` installs dependencies, verifies the plugin patch, builds the web bundle, syncs Capacitor, builds a debug APK, uploads it as an artifact, moves the `latest` tag and publishes a GitHub Release

---

## Deployment

| Part | Platform | Notes |
| --- | --- | --- |
| Web app and API | **Cloudflare Pages** | Serves `dist/` and auto-wires `functions/api/[[path]].ts`; set API keys in the Pages dashboard |
| Alternative | **Vercel** | `vercel.json` pins the Mumbai region and rewrites SPA routes |
| Android app | **GitHub Releases** | Debug-signed APK, rebuilt on every push to `main` |

---

## Roadmap

- [ ] Export the database schema, policies and RPC into `supabase/migrations/`
- [ ] Automated tests for the recommendation engine and API handlers
- [ ] Rate limiting and a stricter CORS policy on the API
- [ ] Release signing for the Android app
- [ ] Complete `.env.example`
- [ ] Add a `LICENSE` file
- [ ] Real collaborative playlists

---

## Music Sources and Legal Notice

Travel Moods does **not** host any audio files. Catalogue data and streams are fetched at runtime from third-party services:

| Source | Used for |
| --- | --- |
| Jamendo and Free To Use Music | Royalty-free tracks |
| iTunes Search API | Looping video art and 30-second previews |
| LRCLIB | Lyrics |
| An unofficial third-party music catalogue integration | Search and playback of the wider catalogue |

The unofficial catalogue integration is **not affiliated with, endorsed by or licensed by** its provider. This project is a personal, educational showcase and is **not intended for public distribution or commercial use**. Anyone deploying it is responsible for complying with the terms of every service it connects to, and should use only licensed or royalty-free sources.

---

## Acknowledgements

- [Supabase](https://supabase.com), [Capacitor](https://capacitorjs.com), [Media3 / ExoPlayer](https://developer.android.com/media/media3), [Cloudflare Pages](https://pages.cloudflare.com)
- [LRCLIB](https://lrclib.net) for synced lyrics
- [Jamendo](https://www.jamendo.com) and [Free To Use Music](https://freetouse.com) for royalty-free tracks
- [Apple iTunes Search API](https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/iTuneSearchAPI/) for previews and video art
- [Google Gemini](https://ai.google.dev) and the [YouTube Data API](https://developers.google.com/youtube/v3)
- [Motion](https://motion.dev), [Lucide](https://lucide.dev), [Tailwind CSS](https://tailwindcss.com)

---

## Author

**Akram**
B.Tech Computer Science, Brainware University

[![GitHub](https://img.shields.io/badge/GitHub-akramiyi-181717?style=flat-square&logo=github)](https://github.com/akramiyi)

If you like this project, consider giving it a ⭐
