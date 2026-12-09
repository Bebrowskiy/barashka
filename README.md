<p align="center">
  <img src="app-icon.png" width="160" alt="Barashka icon">
</p>

# Barashka Music Player

> A personal music player for streaming, local files, playlists, and audio tools.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](license)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.x-green.svg)](https://nodejs.org/)
[![Tauri](https://img.shields.io/badge/Tauri-2.x-blue.svg)](https://tauri.app/)
[![Capacitor](https://img.shields.io/badge/Capacitor-8.x-blue.svg)](https://capacitorjs.com/)
[![GitHub stars](https://img.shields.io/github/stars/Bebrowskiy/barashka?style=social)](https://github.com/Bebrowskiy/barashka/stargazers)

---

## About

Barashka is a music player built with React 19, TypeScript, Tailwind CSS 4, and Vite. It brings streaming catalogs and a local music library together in one app. The project can run in a web browser, as a Tauri desktop app, and as a Capacitor mobile app.

## Download

**[Get the latest release and ready-to-install builds](https://github.com/Bebrowskiy/barashka/releases)**

Release assets include Windows installers (`.msi` and `.exe`), Linux packages (`.deb` and `.AppImage`), macOS disk images (`.dmg`), Android packages, a web archive, and an iOS Simulator app. The Android debug APK is included in each release. When Android release signing is configured, releases also include a signed APK and an Android App Bundle (`.aab`) that can be uploaded to Google Play Console. The iOS app archive is for the Simulator and cannot be installed directly on a physical iPhone.

## Features

### Music and playback

- Search and play music from YouTube Music, Audius, Jamendo, and the Internet Archive.
- Search across several enabled providers at once, or choose a preferred provider.
- Play audio files from your device and manage local tracks in the library.
- Browse tracks, albums, artists, playlists, recommendations, and listening history.
- Queue controls, shuffle, repeat, playback speed, seek, volume, and fullscreen player.
- Lyrics view, audio visualizers, and track information.
- Audio settings include equalizer, ReplayGain, crossfade, and other playback enhancements.
- Sleep timer.

YouTube playback uses the official embedded player. Barashka does not download YouTube tracks; use YouTube's official offline features for those.

### Library and downloads

- Create and manage playlists; import and export CSV, M3U, XSPF, JSPF, and JSON playlists.
- Save tracks, albums, and artists; keep a listening history.
- Import local files and track lists, and organize local music.
- Download eligible non-YouTube streams and convert audio with FFmpeg WebAssembly. Available source streams, output formats, and metadata depend on the provider and browser support.
- Edit local track metadata and block tracks or artists.
- Share tracks and sync selected library data between devices using an encoded export/QR code.

### Integrations and personalization

- Scrobble listening activity to Last.fm, ListenBrainz, Libre.fm, or a self-hosted Maloja server.
- Find lyrics through LRCLib and view Genius annotations where available.
- Configure Jamendo and Audius provider settings in the app.
- Choose light, dark, or system theme; adjust interface, playback, download, and provider settings.
- English and Russian interface translations.
- Desktop Discord Rich Presence.
- Android and iOS builds use Capacitor; background playback and system media controls depend on platform capabilities.

---

## Screenshots

<table>
  <tr>
    <td align="center" width="50%">
      <strong>Light theme</strong><br>
      <img src="screenshots/lightTheme.png" alt="Barashka home screen in the light theme" width="100%">
    </td>
    <td align="center" width="50%">
      <strong>Dark theme</strong><br>
      <img src="screenshots/darkTheme.png" alt="Barashka home screen in the dark theme" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <strong>Fullscreen player</strong><br>
      <img src="screenshots/fullScreenPlayer.png" alt="Barashka fullscreen music player" width="100%">
    </td>
    <td align="center" width="50%">
      <strong>Lyrics</strong><br>
      <img src="screenshots/Lyrics.png" alt="Lyrics displayed in the Barashka fullscreen player" width="100%">
    </td>
  </tr>
</table>

---

## Getting started

### Requirements

- Node.js 18 or newer
- npm 9 or newer

### Install and run

```bash
git clone https://github.com/Bebrowskiy/barashka.git
cd barashka
npm install
npm run dev
```

Vite starts the development app at `http://localhost:3000`.

No environment file is required for the standard web setup. The development server uses port `3000`.

### Build and checks

```bash
npm run build       # Web production build
npm run lint        # ESLint and TypeScript checks
npm test            # Test suite
```

To preview the production build locally:

```bash
npm run build
npm run preview
```

### Desktop and mobile

```bash
# Tauri desktop development and build
npm run tauri:dev
npm run tauri:build

# Capacitor native projects
npm run cap:sync
npm run cap:android
npm run cap:ios
```

Native builds require the platform toolchains: Rust and the relevant Tauri prerequisites for desktop, Android Studio/Android SDK for Android, and Xcode for iOS.

### Releases

Pushing a version tag in the form `v*` starts the GitHub Actions release workflow. The tag version must match `package.json`. The workflow runs lint and tests, then builds web and desktop packages, an Android debug APK, and an iOS Simulator app. When Android signing secrets are configured, it also produces a signed release APK and Android App Bundle (AAB); the AAB is the Android store upload artifact. The iOS artifact targets the Simulator; a physical-device release needs Apple signing and provisioning. Desktop packages are currently unsigned.

On Windows, `npm run release` starts the interactive versioning helper. It updates app and native version files and, after confirmation, commits, tags, and pushes the release.

---

## Project structure

```text
barashka/
├── src/
│   ├── App.tsx                  # App shell and view routing
│   ├── main.tsx                 # React entry point
│   ├── types.ts                 # Shared TypeScript types
│   ├── context/                 # Shared player state
│   ├── components/              # Screens and interface components
│   └── lib/                     # Playback, providers, storage, and services
├── public/                      # Static assets and web app files
├── src-tauri/                   # Tauri desktop application
├── android/                     # Capacitor Android project
├── ios/                         # Capacitor iOS project
├── screenshots/                 # README screenshots
├── scripts/                     # Release and version scripts
├── .github/workflows/           # CI and release workflows
├── index.html
├── vite.config.ts
├── vitest.config.ts
├── capacitor.config.json
└── package.json
```

### Core modules

| Module | Responsibility |
| --- | --- |
| `src/components/` | Home, library, player, settings, profile, and related UI |
| `src/context/PlayerContext.tsx` | Shared playback state and player actions |
| `src/lib/audio-engine.ts` | Audio playback and processing |
| `src/lib/music-api.ts` | Music provider routing and search |
| `src/lib/db.ts` | IndexedDB library data |
| `src/lib/storage.ts` | User preferences and settings |
| `src/lib/playlist-io.ts` | Playlist import and export |
| `src/lib/sync.ts` | Encoded library sync data |
| `src/lib/download-service.ts` | Eligible stream downloads |
| `src/lib/ffmpeg-service.ts` | Browser-based audio conversion and metadata |

## Keyboard shortcuts

Shortcuts are ignored while typing in an input, textarea, or editable field.

| Action | Shortcut |
| --- | --- |
| Play or pause | `Space` |
| Next track | `Ctrl/Cmd + N` |
| Previous track | `Ctrl/Cmd + P` |
| Seek forward 5 seconds | `→` |
| Seek forward 10 seconds | `Shift + →` |
| Seek backward 5 seconds | `←` |
| Seek backward 10 seconds | `Shift + ←` |
| Volume up / down | `↑` / `↓` |
| Mute | `M` |
| Shuffle | `S` |
| Repeat | `R` |
| Fullscreen player | `F` |
| Queue | `Q` |
| Lyrics | `L` |
| Show shortcuts | `?` |

## Technology

| Technology | Use |
| --- | --- |
| React 19, TypeScript 5.8 | User interface and application logic |
| Vite 6, Tailwind CSS 4 | Development, build, and styling |
| Motion, Lucide React | Animations and icons |
| IndexedDB | Browser-side library storage |
| FFmpeg WebAssembly | Audio conversion and metadata |
| Tauri 2 | Desktop app |
| Capacitor 8 | Android and iOS app shells |
| Vitest | Unit tests |

## License

Barashka is licensed under the [MIT License](license).

## Acknowledgments

- [Tauri](https://tauri.app/)
- [Capacitor](https://capacitorjs.com/)
- [FFmpeg](https://ffmpeg.org/)
- Open-source contributors and music service providers

---

> _Listen the way you want._
