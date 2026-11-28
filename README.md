# 🎮 Gamer Engine AI

**AI-assisted Android app and game development with MCP.**

Experimental v3.0 • Termux / Linux • Java • Canvas 2D • OpenGL ES

## Getting started

Source publication is pending. After the source is uploaded, run:

```sh
pkg install nodejs git unzip -y
git clone https://github.com/dadai131/Gamer-engine-ai.git
cd Gamer-engine-ai
npm ci
npm run setup:toolchain
npm start
```

## AI integration

Claude Code: `claude mcp add gamer-engine -- node /absolute/path/src/server.js`

OpenCode, Cursor and other MCP clients: configure a local stdio server with command `node` and the absolute path to `src/server.js`.

## Features and roadmap

The v3 distribution contains Android build tooling, native Java templates, Canvas 2D and OpenGL ES starter scenes, build caching, procedural map generation and asset discovery. Advanced physics, live editing, autonomous agent management and multiplayer are planned. Android device validation is pending.

## Português

Ferramenta experimental para criar aplicativos e jogos Android com IA. A publicação do código-fonte ainda está pendente. Não é um motor de jogos completo.
