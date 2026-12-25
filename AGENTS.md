# AGENTS.md — MONSOON PROTOCOL

For any game-development task, load the `router` skill first and follow the skill it points to.

Pinned active skills for this project:
- `game-loop`
- `threejs-scene-setup`
- `threejs-materials-lighting`
- `game-visuals`
- `shader-programming`
- `game-ai`
- `input-systems`
- `camera-systems`
- `audio-design`
- `game-feel`
- `performance-optimization`
- `web-game-playtest`

Hard pass limit for `game-loop`: Maximum 4 iterative visual/gameplay polish passes after core build (DO NOT run uncapped Ultra loops).

## Hard Engineering Rules
- Zero external runtime assets (100% procedural PBR textures, 3D geometry, GLSL shaders, sky dome, Web Audio).
- Strict TypeScript (`strict: true`, `noUnusedLocals: true`, `noImplicitAny: true`). Zero `@ts-ignore`, zero `as any`, zero `// TODO`, zero native `alert()`/`confirm()`/`prompt()`.
- Three.js r182–r188+ APIs: use `Timer` (never `THREE.Clock`), `THREE.PCFShadowMap` (never `PCFSoftShadowMap`), strict color spaces (`SRGBColorSpace` for albedo, `NoColorSpace` for data/normal/roughness/height), single Sun `DirectionalLight` shadows only (never PointLight shadows), `OutputPass` at end of every `EffectComposer`.
- Decoupled pure TypeScript simulation state independent of Three.js so Vitest runs headlessly and restart resets cleanly with zero GPU memory leaks.
- Unrestricted Low / Medium / High / Ultra graphics presets on ALL devices (persisted in localStorage; device detection picks only initial default).
