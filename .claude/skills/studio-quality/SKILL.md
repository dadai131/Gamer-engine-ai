---
name: studio-quality
description: Design, implement and validate Android apps and games using the native MCP.
---
Choose a coherent visual direction before writing code. Define palette, typography, spacing, HUD, touch targets (48dp), loading, empty and error states. For games specify core loop, feedback, progression, difficulty, frame budget and asset budget. Use studio_catalog to locate free assets; verify license per asset, record URL and credits, never use paid packs. Use consistent sprite scale and animation frames, compressed textures and audio. Apply a studio template only on a new project or with permission to replace MainActivity. Extend the starter into the requested game and replace placeholder graphics. Build, sign, inspect logs, playtest on device, test lifecycle and input. Do not report success without evidence. Use external Godot only if installed and needed; the native build does not export Godot projects.

## Performance and release gate
Use fixed-step simulation with capped catch-up, pooled particles, spatial partitioning for crowded scenes, texture atlases and viewport culling. Avoid allocations in frame loops. Design for 60 FPS but measure on device; reduce effects if frame time exceeds 16.7 ms. Include pause/resume, save recovery, touch feedback, accessible contrast and coherent typography. For each game, implement a playable loop, meaningful progression, distinct enemies, readable HUD, audio feedback and onboarding. Verify licenses before importing assets. Use generate_world for reproducible maps, search_assets for CC0 discovery and analyze_crash for log evidence. Do not claim performance or quality without tests.

## Engine selection
Default to Sketchware-compatible lightweight builds. In auto mode choose modern_app, canvas2d or gles3d based on project requirements. Do not claim unsupported external engines are installed. Check doctor before building.
