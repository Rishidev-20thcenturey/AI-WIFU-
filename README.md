# 🌸 Live Anime AI Waifu

[![Node.js Version](https://img.shields.io/badge/Node.js-18%2B%20%7C%2020%2B-339933.svg?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![TypeScript Version](https://img.shields.io/badge/TypeScript-5.8.2-3178C6.svg?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React Version](https://img.shields.io/badge/React-19.0.1-61DAFB.svg?logo=react&logoColor=black)](https://react.dev/)
[![Three.js](https://img.shields.io/badge/Three.js-r185-000000.svg?logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Pixiv Three-VRM](https://img.shields.io/badge/@pixiv/three--vrm-v3.5.5-FF69B4.svg)](https://github.com/pixiv/three-vrm)
[![Google GenAI SDK](https://img.shields.io/badge/@google/genai-v2.4.0-4285F4.svg?logo=google&logoColor=white)](https://www.npmjs.com/package/@google/genai)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-v4.1.14-38B2AC.svg?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

An interactive, real-time 3D Anime AI Companion powered by **Google Gemini API**, **Three.js** with `@pixiv/three-vrm`, dynamic procedural facial animation, real-time bidirectional WebSocket voice streaming, multimodal vision awareness, and an RPG affection bond engine.

---

## 📑 Table of Contents

- [Overview](#-overview)
- [System Architecture](#-system-architecture)
- [Verified Feature Set](#-verified-feature-set)
  - [3D VRM & 2.5D Rendering Engine](#1-3d-vrm--25d-rendering-engine)
  - [Voice & Audio Synthesis](#2-voice--audio-synthesis)
  - [Multimodal Vision & Camera Feeds](#3-multimodal-vision--camera-feeds)
  - [Character Persona Archetypes](#4-character-persona-archetypes)
  - [RPG Soulbound Affection & Memory Core](#5-rpg-soulbound-affection--memory-core)
  - [Procedural Music Lounge](#6-procedural-music-lounge)
  - [Cyber Deck & Level 10 UI](#7-cyber-deck--level-10-ui)
- [Project Directory Structure](#-project-directory-structure)
- [Backend API Reference](#-backend-api-reference)
- [Getting Started](#-getting-started)
  - [Prerequisites](#prerequisites)
  - [Installation](#installation)
  - [Environment Variables](#environment-variables)
  - [Development Server](#development-server)
  - [Production Build](#production-build)
- [Custom 3D Avatar Loading](#-custom-3d-avatar-loading)
- [Technical Stack & Dependencies](#-technical-stack--dependencies)
- [Current Limitations & Real-World Constraints](#-current-limitations--real-world-constraints)
- [Development Roadmap](#-development-roadmap)
- [Contributing](#-contributing)
- [License](#-license)

---

## 🌟 Overview

**Live Anime AI Waifu** bridges interactive 3D virtual avatars and modern large multimodal models into a unified desktop-grade experience. Rather than relying on static images or pre-baked video loops, it renders fully articulated **VRM 1.0 & 0.0 anime models** directly in WebGL via Three.js with secondary spring bone physics, natural gaze tracking, autonomous breathing, and audio-driven viseme lip synchronization.

Conversations are driven through two distinct modes:
1. **Multimodal Single-Trip Dialogue**: High-speed conversational turns combining emotional classification, physical gesture cues, bilingual Japanese phrases, and direct Gemini Flash neural audio synthesis.
2. **Quantum Voice Calls (Live Audio WebSocket)**: Real-time low-latency bidirectional PCM voice communication via the Gemini Multimodal Live API over `/ws/live`.

---

## 🏗️ System Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                          BROWSER CLIENT (React 19)                          │
├────────────────────────────────┬────────────────────────────────────────────┤
│   3D VRM Scene (Three.js)      │           Audio & Voice Pipeline           │
│   - @pixiv/three-vrm (v3.5)    │   - Web Audio API (24kHz / 16kHz PCM)      │
│   - Spring bone hair/cloth     │   - Real-time Viseme Lip-Sync Analyzer     │
│   - Eye blinking & breathing   │   - Speech-to-Text & Push-to-Talk Mic      │
│   - Gaze cursor tracking       │   - Web Audio Procedural Synthesizer       │
├────────────────────────────────┼────────────────────────────────────────────┤
│   Level 10 Cyber Deck UI       │           Client Engines & State           │
│   - Persona Roster Medallions  │   - RPG Affection Engine (0 - 100 XP)      │
│   - Live Vision PiP & Snapshot │   - Persistent Memory Core (localStorage)  │
│   - Reaction Gem Hotbar        │   - Scenery & Wardrobe Customization       │
└────────────────┬───────────────┴────────────────────────────┬───────────────┘
                 │ HTTP REST (JSON & Audio)                   │ WebSocket (/ws/live)
                 ▼                                            ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         NODE.JS BACKEND (server.ts)                         │
├─────────────────────────────────────────────────────────────────────────────┤
│   - Express 4 API server with Vite middleware integration in development    │
│   - Static 3D VRM/GLB asset scanner with glTF binary magic header validation│
│   - Direct Gemini SDK orchestrator (@google/genai v2.4.0)                   │
│   - WebSocket Relay: Client PCM Audio Chunks ⮂ Gemini Live API Stream       │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                              GOOGLE GEMINI API                              │
├─────────────────────────────────────────────────────────────────────────────┤
│   • Text & Multimodal Chat: gemini-3.8-flash / gemini-flash-latest          │
│   • Neural Voice Synthesis (TTS): gemini-3.1-flash-tts-preview (8 voices)   │
│   • Low-Latency Voice Streaming: gemini-3.8-live / flash-live-preview       │
│   • Microphone Audio Transcription: gemini-3.5-transcribe                   │
│   • Vision Optic Frame Analysis: gemini-3.8-flash (multimodal vision)       │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 🎮 Verified Feature Set

### 1. 3D VRM & 2.5D Rendering Engine
- **Full VRM 1.0 & 0.0 Support**: Implemented via `@pixiv/three-vrm` with automatic skeleton combining and orientation correction (`VRMUtils.rotateVRM0`).
- **Spring Bone Physics**: Real-time simulation of hair strands, ribbons, skirts, and accessory dynamics based on model inertia and head turns.
- **Natural Micro-Gestures**:
  - Gaze and head tracking smoothly follows cursor/pointer coordinates.
  - Procedural autonomous double-blinking with randomized timing.
  - Trigonometric breathing cycle applied across chest and upper spine bones.
- **Viseme Lip Synchronization**:
  - Web Audio Analyser decodes active speech frequencies and maps energy volume directly into VRM blendshape expressions (`aa`, `ih`, `ou`, `ee`, `oh`).
- **Interactive Stance & Emotion Hotbar**:
  - Poses: Neutral, Idol, Cheerful, Tsundere, and Miko stances.
  - Gestures: `👋 Wave`, `💖 Headpat`, `🌸 Shy`, `💢 Pout`, and `💃 Dance`.
  - Physical interaction: Click head for head-pat reaction with particle bursts; click cheeks to poke.
- **Dynamic 2.5D Fallback Canvas**: High-performance animated 2D canvas with emotion blend layers when WebGL 3D is disabled or unavailable.

### 2. Voice & Audio Synthesis
- **Neural Voice Actors**: 8 distinct voices provided via Gemini TTS:
  `Kore` (Clear Female), `Aoede` (Celestial Angelic), `Zephyr` (Spirited Tsundere), `Puck` (Playful Kouhai), `Fenrir` (Mature Kuudere), `Charon` (Deep Calm), `Leda` (Devoted Maid), `Orus` (Soft Male).
- **Quantum Voice Calls**: Bidirectional low-latency voice call engine streaming raw linear PCM 16-bit audio over a dedicated WebSocket bridge to Gemini Live.
- **Audio Controls**: Pitch, speaking rate, master volume, and live audio transcriptions.

### 3. Multimodal Vision & Camera Feeds
- **Live Vision Picture-in-Picture (PiP)**: Real-time webcam feed with on-screen reticle and one-tap frame capture.
- **Vision Frame Inspection**: Passes compressed JPEG base64 frames to Gemini multimodal vision for contextual commentary and emotional reactions.
- **Photo Studio & Snapshot Export**: High-resolution canvas snapshot generator producing stylized Polaroid-style souvenir photos with character signatures.

### 4. Character Persona Archetypes
The application ships with 6 distinct character presets defined in `src/data/characters.ts`:

| Persona | Archetype | Default Voice | Personality Highlights |
|---|---|---|---|
| **Sybran (サイブラン)** | Code27 Hologram Idol | `Kore` | Energetic, tech-savvy idol living in a desktop capsule; loves lofi beats and dancing. |
| **Mai Sakurajima (桜島 麻衣)** | Kuudere Actress | `Fenrir` | Composed, witty, mature senior who teases with high school charm and deep affection. |
| **Aoi (葵)** | Cyber Maid | `Leda` | Devoted, bubbly, slightly clumsy cyber maid using sweet Japanese honorifics. |
| **Kira (きら)** | Tsundere Gamer Catgirl | `Zephyr` | Feisty, sharp-tongued gamer with twitching cat ears; gets easily flustered by compliments. |
| **Yukiko (雪子)** | Gentle Shrine Maiden | `Aoede` | Angelic Yamato Nadeshiko offering peaceful shrine blessings and soothing comfort. |
| **Sakura (さくら)** | Sweet Kouhai | `Puck` | Cheerful childhood schoolmate with an undeniable, blushing crush on Senpai. |

### 5. RPG Soulbound Affection & Memory Core
- **Affection System (0–100 XP)**:
  - Interaction rewards: Daily chats, compliments, head-pats, and photo sharing increase affection levels.
  - Relationship progression: Levels 1 through 5 unlock intimate dialogue, exclusive voice lines, and special reaction animations.
- **Persistent Memory Core**:
  - Automatically captures episodic user facts (e.g., favorite foods, hobbies, projects) and injects them into future dialogue context.
  - Persistent storage in `localStorage` across reloads and sessions.

### 6. Procedural Music Lounge
- Built-in multi-track ambient audio player with anime lofi, chill study beats, and synthwave melodies.
- Dynamic character dance mode triggered synchronously when music is active.

### 7. Cyber Deck & Level 10 UI
- Glassmorphic holographic drawer with multi-stage gradient badges and hover micro-animations.
- 1-tap anime skill reaction gems for instant emotional expressions.
- Dual camera framing dock: toggle between upper-body close-up (`portrait`) and full-body stage (`full`).

---

## 📁 Project Directory Structure

```
├── .github/
│   └── workflows/
│       └── ci.yml                     # GitHub Actions CI lint and build workflow
├── public/
│   ├── avatar.vrm                     # Default 3D avatar model
│   ├── avatar_a.vrm                   # Alternative avatar model A
│   ├── avatar_b.vrm                   # Alternative avatar model B
│   ├── avatar_c.vrm                   # Alternative avatar model C
│   ├── 7903223404901736379.vrm.glb    # High-poly character GLB asset
│   ├── code27_bedroom_bg.jpg          # Scenery backdrop
│   ├── code27_sybran_waifu.jpg        # Character portrait asset
│   ├── mai_fullbody_waifu.jpg         # Full-body character illustration
│   └── mai_waifu.jpg                  # Character portrait illustration
├── src/
│   ├── assets/
│   │   └── images/                    # Background scenery and character artwork
│   ├── components/
│   │   ├── VRMCharacterCanvas.tsx     # 3D Three.js VRM loader, bones, camera dock & gestures
│   │   ├── AnimeCharacterCanvas.tsx   # 2.5D dynamic fallback character canvas
│   │   ├── CompanionHeader.tsx        # Top status bar, affection relic & live call indicators
│   │   ├── CompanionChatBar.tsx       # Cyber deck input capsule, mic trigger & quick actions
│   │   ├── CompanionMenuDrawer.tsx    # Slide-out menu: persona roster, wardrobe & features
│   │   ├── LiveVisionPiP.tsx          # Real-time camera feed picture-in-picture
│   │   ├── CameraVisionModal.tsx      # Camera snapshot modal for vision inspection
│   │   ├── ChatHUD.tsx                # Floating conversational bubble HUD
│   │   ├── WardrobeModal.tsx          # Scenery switcher and appearance customization
│   │   ├── VoiceSettingsModal.tsx     # Gemini TTS voice actor selection & audio sliders
│   │   ├── AffectionModal.tsx         # Affection status, level milestones & stats
│   │   ├── MemoryCoreModal.tsx        # Persistent memory core inspector and facts editor
│   │   ├── MusicPlayerModal.tsx       # Procedural anime lofi music player
│   │   └── SnapshotModal.tsx          # Photo studio canvas exporter
│   ├── data/
│   │   ├── characters.ts              # 6 Character preset configurations & system prompts
│   │   └── sceneries.ts               # Background themes and aesthetic gradients
│   ├── services/
│   │   ├── geminiService.ts           # REST API client & client-side Gemini fallback
│   │   ├── geminiLiveClient.ts        # WebSocket client for real-time live voice calls
│   │   ├── audioEngine.ts             # Web Audio API context, viseme analyzer & PCM decoder
│   │   ├── memoryEngine.ts            # Persistent episodic memory storage
│   │   ├── musicEngine.ts             # Procedural synth & audio tracks
│   │   └── liveReactionEngine.ts      # Real-time emotion reaction triggers
│   ├── types.ts                       # Shared TypeScript interfaces and enums
│   ├── App.tsx                        # Root React component orchestrating state
│   ├── main.tsx                       # React DOM entry point
│   ├── index.css                      # Tailwind CSS v4 styling & animations
│   └── vite-env.d.ts                  # Vite client type definitions
├── server.ts                          # Express backend, Gemini SDK routes & WebSocket bridge
├── index.html                         # HTML5 shell with OpenGraph metadata
├── package.json                       # Project manifest, scripts & dependencies
├── tsconfig.json                      # TypeScript strict compiler configuration
├── vite.config.ts                     # Vite build configuration with Tailwind v4
├── .env.example                       # Environment template
├── LICENSE                            # MIT License
└── README.md                          # Repository documentation
```

---

## 📡 Backend API Reference

The backend Express application (`server.ts`) exposes 11 REST endpoints and 1 WebSocket gateway:

| Method | Route | Description | Request Body / Parameters | Response |
|---|---|---|---|---|
| `GET` | `/api/health` | Service health status & API key verification | None | `{ status: "ok", hasApiKey: boolean, port: number }` |
| `GET` | `/api/models/active-vrm` | Scans for valid VRM/GLB models using binary header validation | None | `{ available: boolean, filename: string, url: string }` |
| `GET` | `/api/models/file/:filename` | Streams raw binary 3D model with glTF binary headers | URL param `:filename` | Binary file stream (`application/octet-stream`) |
| `POST` | `/api/models/download-remote` | Downloads a remote VRM file and saves to local server storage | `{ url: string, filename?: string }` | `{ success: boolean, path: string, size: number }` |
| `POST` | `/api/chat-with-voice` | Single-trip conversational response with emotion tag & TTS audio | `{ message, characterId, systemPrompt, chatHistory, affectionScore, voiceName, image? }` | `{ reply, emotion, action, japanesePhrase, affectionDelta, audioBase64, sampleRate }` |
| `POST` | `/api/transcribe-audio` | Transcribes spoken microphone audio into text | `{ audioBase64: string, mimeType?: string }` | `{ text: string }` |
| `POST` | `/api/extract-memory` | Extracts long-term episodic facts from user input | `{ message: string, currentMemories?: string[] }` | `{ facts: string[] }` |
| `POST` | `/api/consolidate-call-memory`| Consolidates live voice call transcript into relationship memories | `{ transcript: string, characterName: string }` | `{ memories: string[] }` |
| `POST` | `/api/generate-music` | Generates procedural track parameters for the music lounge | `{ mood?: string, genre?: string }` | `{ title, bpm, scale, notes, chords }` |
| `POST` | `/api/tts` | Synthesizes spoken neural audio for arbitrary text | `{ text: string, voiceName?: string }` | `{ audioBase64: string, sampleRate: number }` |
| `POST` | `/api/vision` | Analyzes image frame with character persona | `{ imageBase64: string, characterId?: string, prompt?: string }` | `{ analysis, emotion, reaction }` |
| `WS` | `/ws/live` | Bidirectional real-time WebSocket for Gemini Multimodal Live API | Linear PCM chunks (24kHz / 16kHz) | Audio chunks & real-time text transcription |

---

## 🚀 Getting Started

### Prerequisites
- **Node.js**: `v18.0.0` or higher (`v20.x` recommended)
- **npm**: `v9.0.0` or higher (or `pnpm` / `yarn`)
- **Google Gemini API Key**: Obtain a key from [Google AI Studio](https://aistudio.google.com/app/apikey).
- **Web Browser**: Chrome 110+, Edge 110+, or Firefox 115+ (WebGL 2.0 and Web Audio API support required).

### Installation
1. Clone the repository:
   ```bash
   git clone https://github.com/your-username/live-anime-ai-waifu.git
   cd live-anime-ai-waifu
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

### Environment Variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

Edit `.env` and provide your credentials:
```env
# Required: Google Gemini API key
GEMINI_API_KEY=your_actual_gemini_api_key_here

# Optional: Server listening port (default: 3000)
PORT=3000

# Optional: Host URL (default: http://localhost:3000)
APP_URL=http://localhost:3000
```

### Development Server
Run the unified full-stack server (Node backend + Vite frontend middleware):
```bash
npm run dev
```

Open your browser at `http://localhost:3000`.

### Production Build
1. Compile the frontend bundle with Vite and package the Node server with esbuild:
   ```bash
   npm run build
   ```

2. Start the compiled production server:
   ```bash
   npm start
   ```

3. Run TypeScript type checks:
   ```bash
   npm run lint
   ```

---

## 👗 Custom 3D Avatar Loading

You can load any custom anime 3D character in `.vrm` format:

1. **Option A — Upload via UI**:
   - In the application, click the **"Upload VRM"** button in the bottom camera dock.
   - Select your `.vrm` or `.glb` file. The Three.js loader reads the file via `FileReader` and mounts the model into the scene immediately.

2. **Option B — Place in `public/`**:
   - Copy your `.vrm` model into the `public/` folder (e.g., `public/avatar.vrm`).
   - The server scanner automatically detects files with valid glTF binary magic headers (`0x46546C67`).

> **Compatible Sources**: Models created in [VRoid Studio](https://vroid.com/en/studio), downloaded from [VRoid Hub](https://hub.vroid.com/), or purchased on [Booth.pm](https://booth.pm/) are fully supported.

---

## 🛠️ Technical Stack & Dependencies

| Layer | Technologies |
|---|---|
| **Frontend Framework** | React 19.0.1, TypeScript 5.8.2 |
| **3D Rendering** | Three.js r185, `@pixiv/three-vrm` 3.5.5 |
| **Styling & Animation** | Tailwind CSS v4.1.14, Motion 12.23.24, Lucide Icons |
| **Audio & Speech** | Web Audio API, Gemini 3.1 Flash TTS, Web Speech API fallback |
| **Backend Framework** | Node.js, Express 4.21.2, `ws` 8.21.3 |
| **AI SDK** | `@google/genai` v2.4.0 (Gemini 3.8 Flash, Gemini Live, Gemini TTS) |
| **Build Tools** | Vite 6.2.3, `@tailwindcss/vite`, `esbuild`, `tsx` |

---

## ⚠️ Current Limitations & Real-World Constraints

To ensure technical transparency, the following constraints reflect the actual current implementation:

- **Browser Audio Autoplay Policy**: Modern browsers restrict automatic audio playback until the user clicks anywhere in the interface. Click or tap once to enable speech output.
- **Microphone Permissions**: Real-time voice calls (`/ws/live`) and audio transcription require explicit browser microphone permission.
- **VRM Spring Bone Performance**: Running high-poly avatars (>100,000 vertices) on low-power mobile GPUs may cause frame drops. Use the 2.5D rendering engine toggle in the top bar for optimal mobile performance.
- **Gemini Live Availability**: The WebSocket Live API requires an active network connection and valid Gemini API key. If the Live API disconnects, the system automatically falls back to single-trip voice synthesis.

---

## 🗺️ Development Roadmap

- [x] **v1.0.0 (Current)**:
  - 3D VRM 1.0/0.0 Three.js rendering with spring bones and viseme lip-sync.
  - Gemini Flash Multimodal Single-Trip Dialogue with neural voice audio.
  - Real-time bidirectional WebSocket voice streaming via Gemini Multimodal Live API.
  - 6 anime character presets with distinct personas, voices, and catchphrases.
  - RPG affection progression and persistent episodic memory core.
  - Live Vision PiP and photo snapshot inspection.
  - Procedural anime lofi music player.
  - GitHub Actions CI workflow for automated linting and build checks.
- [ ] **v1.1.0 (Planned)**:
  - Full-body inverse kinematics (IK) support with webcam motion tracking.
  - Custom VRM wardrobe attachment system (hats, glasses, props).
  - Multi-language voice translation for Japanese, Spanish, and Mandarin.
- [ ] **v1.2.0 (Planned)**:
  - Desktop companion overlay mode (transparent window Electron wrapper).
  - Local speech synthesis fallback using ONNX runtime in WebAssembly.

---

## 🤝 Contributing

Contributions are welcome! Please follow these steps:

1. Fork the repository.
2. Create a feature branch: `git checkout -b feature/amazing-feature`.
3. Verify TypeScript compilation and lint checks: `npm run lint`.
4. Verify the production build: `npm run build`.
5. Commit your changes with a descriptive message: `git commit -m "feat: add amazing feature"`.
6. Push to your branch: `git push origin feature/amazing-feature`.
7. Open a Pull Request.

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
