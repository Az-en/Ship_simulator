# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Maritime fleet simulator: a NestJS 11 + Socket.IO backend that simulates 15 ships at 1 Hz, and a Next.js 16 / React 19 + Leaflet dashboard. `backend/` and `frontend/` are independent packages (merged from separate repos); there is no root package or workspace, so run every command from inside the relevant one.

## Commands

Backend (`cd backend`, npm):

```bash
npm run start:dev                                      # http + ws on :4000 (PORT overrides)
npm run build
npm run lint                                           # runs with --fix, so it modifies files
npx jest --runInBand                                   # all unit tests
npx jest src/simulator/roles/role.service.spec.ts      # one file
npx jest src/simulator/simulator.service.spec.ts -t "name"
npm run test:e2e                                       # test/*.e2e-spec.ts, boots the full AppModule
```

Frontend (`cd frontend`, pnpm; ignore the README's npm commands for this package):

```bash
pnpm dev      # :3000, expects the backend on :4000
pnpm build    # also the type check
pnpm lint
```

There are no frontend tests. `frontend/AGENTS.md` applies: this Next.js version has breaking changes, so read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code. React Compiler is enabled.

## Architecture

**All state is in memory; `backend/data/fleet.json` is the seed.** It holds the bounding box, navigable-water polygon, ports and fleet, and is read separately by `SimulatorService`, `PortsService`, `CoordinatesController` and `ShipRoutingService`. `originalData.json` is the official dataset; `fleet.json` differs only in one water vertex, moved because the official shores cross at the strait and block most routes. Restarting the backend resets ships, zones, alerts and roles.

**Tick loop** (`SimulatorService`): nothing moves until Command sends `startSimulator`, which computes the initial A* paths. Each `tick()` moves ships by `SIM_TIME_SCALE` simulated seconds (`src/config.ts`, default 60), checks geofences (every ship × zone), checks proximity (every ship pair, ≤ 2 km), then pushes a snapshot to the `fleetUpdate$` subject. `AlertsService` similarly exposes `alert$`. `SimulatorGateway` subscribes to these (plus `zones$` and `running$`) and broadcasts, so services never touch sockets directly. It also sends `initialState` to each new client and checks the sender's role before every command; REST is read-only so that nothing bypasses this.

**Alerts**: `AlertsService` keys each alert by its ongoing condition, so `dispatch*` is safe to call every tick. Geofence alerts outlive the breach until acknowledged; the others resolve when the condition ends.

**Zones and routing**: adding, editing or deleting a zone rebuilds the in-memory 0.1° grid without nodes or edges that touch a zone (each buffered by 0.2 km), then reroutes affected and stranded ships in the background via `setImmediate`. An empty path means `STRANDED`. Breach detection uses the raw polygon; routing uses the buffered one.

**Frontend data flow**: `AppInitializer` (`src/app/init.tsx`, mounted in the root layout) opens the single socket and loads static map data over REST. `fleetStore` owns the socket and all server event listeners and forwards alerts and roles to `alertStore` and `role.ts`. Components send commands with `sendToServer()` from `fleetStore`, which shows refusals as toasts. State changes only when the server broadcasts them; don't add optimistic updates. `src/hooks/useSocket.tsx` is unused and opens its own connection.

**Marker movement**: `ship-marker.tsx` moves its Leaflet marker itself on animation frames (maths in `src/lib/ship-motion.ts`), and React only sets the initial position. Don't pass live positions to the `Marker`'s `position` prop.

## Gotchas

- **Longitude naming is inconsistent**: ship positions use `{lat, long}`, Leaflet and grid nodes use `{lat, lng}`, paths and ports use `[lat, lng]` tuples, and Turf needs `[lng, lat]`. The `geoMath.ts` helpers accept either `lng` or `long`; routing uses `[lat, lng]` tuples. Zone coordinates may arrive flat or nested in a ring (Leaflet's format).
- **`Ship.takeSnapshot()` has a side effect**: it includes `path` only if the path changed, then clears that flag. Call it only when broadcasting to everyone; use `getData()` anywhere else.
- `Ship` status is derived in `getStatus()` from separate flags (held, stranded, arrived, rerouting, fuel); there is no `setStatus`.
- `react-leaflet-draw` never removes its edit/delete listeners and rebuilds its toolbar when `onCreated` changes, hence the manual listeners in `zone-layer.tsx`.
- The misspellings `NewRestrictidArea` (socket event), `RestrictidAreaType` and `Postition` are part of the existing contract; renaming the event means changing both packages.
- `Status.NORMAL` is `'normal'` while the other values are uppercase; `fleetStore` uppercases every status on receipt. Ship and alert types are duplicated by hand in `frontend/src/types/`.
- The frontend reads the backend URL from `NEXT_PUBLIC_BACKEND_URL` (`src/lib/config.ts`), defaulting to `http://localhost:4000`.

## Docs vs. reality

- Roles are tied to the socket ID, so a page refresh releases them. `backend/docs/role_locking_plan.md` is the original design. Directives still apply immediately; captains cannot respond to them yet.
- `backend/docs/backend_audit.md` and `frontend/docs/frontend_audit.md` compare the code to the original problem statement (PDF in `backend/docs/`). Alerts, directives and stranded handling have been built since, but captain responses, NLP distress parsing and history playback are still missing.
- `frontend/src/lib/fleet-data.ts` is mostly mock data from the layout phase. `zones-panel.tsx` uses it and isn't mounted; `status-badge.tsx` and the port fallback in `command-controls-panel.tsx` still import from it.
