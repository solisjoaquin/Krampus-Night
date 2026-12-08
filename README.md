# 🎄 Krampus Night (MVP)

Juego multijugador por WebSocket sobre **Netlify Server** (Early Access). Reglas: ver "Krampus Night — Reglas v2".

## Probar
1. `npm install`
2. `npx netlify dev` (CLI 27.17.0 o superior, Node 24+)
3. Abrí `http://localhost:8888` en varias pestañas (modo prueba: desde 4 jugadores).

## Deploy
`netlify deploy --prod` o push a Git. Netlify detecta `netlify/server/` solo.

## Estructura
- `netlify/server/game.mjs`: motor de reglas v2 (puro, sin red).
- `netlify/server/index.mjs`: salas, temporizadores y WebSocket (`/ws`).
- `public/index.html`: cliente móvil (HTML + JS sin build).
- `sim.mjs`: simulación de balance (`npm run sim`).

## Límites del MVP
- Las salas viven en la memoria de **una instancia**. En Free/Personal Netlify corre 1 sola instancia; en otros planes puede escalar a 3 y los jugadores de una sala podrían caer en instancias distintas. Antes de lanzar en serio: guardar salas en Netlify Database/Blobs o fijar una sola instancia.
- Si la instancia se reinicia o duerme (5 min sin actividad), se pierden las salas.
- Los clientes se reconectan solos con su token (`resume`).
