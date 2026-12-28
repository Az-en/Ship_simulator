# Maritime Fleet Command & Simulation System

A full-stack maritime operations and vessel simulation platform composed of a high-performance **NestJS simulation backend** and a real-time **Next.js tactical command centre frontend**. The system simulates a commercial fleet of 15 vessels navigating ocean waters, computes dynamic A* routes around interactive exclusion zones with safety buffers, performs real-time geofence and proximity conflict detection at 1 Hz, and enforces exclusive position locking between system-wide **Command** and per-vessel **Captain** roles.

```
Ship_simulator/
├── backend/       # NestJS 11 + Socket.IO maritime simulation engine
├── frontend/      # Next.js 16 + React 19 + Leaflet tactical command centre
└── README.md      # Root repository documentation
```

---

## 1. Project Overview

This platform provides an end-to-end operational environment for monitoring, routing, and commanding commercial maritime traffic within designated oceanic boundaries. It solves key challenges in maritime traffic management, fleet simulation, and command coordination:

- **Dual-Tier Operations Architecture**:
  - **Backend (`backend/`)**: Runs a drift-compensated 1 Hz simulation loop controlling 15 active commercial vessels with continuous telemetry (position, speed, heading, fuel burn, cargo, and operational status). Handles spatial graph pathfinding, Turf-buffered exclusion zones, automatic alert lifecycle management, and in-memory exclusive role allocation.
  - **Frontend (`frontend/`)**: An interactive Next.js tactical command dashboard featuring Leaflet-based vector ocean mapping, live vessel marker interpolation, in-browser polygon zone drawing, real-time alert triage, and command directive issuance.
- **Exclusive Multi-Role Operational Scoping**: Enforces strict role isolation via WebSockets. Exactly one active client can claim the system-wide `COMMAND` role (monitoring the full fleet, issuing navigation directives, and drawing restricted zones), while individual vessels can each be claimed by at most one `CAPTAIN` role (scoped single-vessel telemetry and directive monitoring).
- **Dynamic A\* Rerouting with Safety Buffers**: When operators draw restricted maritime zones on the map, the backend applies a 0.2 km safety margin using Turf.js, recalculates the ocean navigation graph, and recalculates paths for affected vessels in non-blocking background workers.
- **Automated Collision & Geofence Alerting**: Evaluates vessel positions on every tick to detect restricted zone breaches and vessel-to-vessel proximity conflicts (< 2.0 km), broadcasting stateful alerts (`ACTIVE`, `ACKNOWLEDGED`, `RESOLVED`) to connected operators.
- **Live Command Directives**: Command operators can select any vessel to issue emergency stops (`DirectiveStop`), assign new destination ports with automatic route calculation (`DirectiveNewCourse`), or resume normal operations (`DirectiveResume`).

---

## 2. Implementation Details

### Architecture & System Data Flow

```
+---------------------------------------------------------------------------------------------------+
|                                      FRONTEND (Next.js 16)                                        |
|                                     http://localhost:3000                                         |
|                                                                                                   |
|  +--------------------+   +-----------------------+   +-------------------+   +----------------+  |
|  |     Role Gate      |   |   Tactical MapCanvas  |   |  Command Controls |   |  Alerts Panel  |  |
|  | (Command/Captain)  |   | (React-Leaflet/Draw)  |   |   (Directives)    |   | (Triage/Ack)   |  |
|  +---------+----------+   +-----------+-----------+   +---------+---------+   +-------+--------+  |
|            |                          |                         |                     |           |
|            |         Zustand Stores (fleetStore, roleStore, alertStore, coordinatesStore)         |
+------------+--------------------------+-------------------------+---------------------+-----------+
             |                          |                         |                     |
             |  REST API (Axios)        |                         |                     |
             |  /coordinates/*          |                         |                     |
             |  /simulator/*            |   WebSocket (Socket.IO) |                     |
             |                          |   Port 4000             |                     |
             v                          v                         v                     v
+---------------------------------------------------------------------------------------------------+
|                                      BACKEND (NestJS 11)                                          |
|                                     http://localhost:4000                                         |
|                                                                                                   |
|                       +--------------------------------------------------+                        |
|                       |        WebSocket Gateway (SimulatorGateway)      |                        |
|                       +------------------------+-------------------------+                        |
|                                                |                                                  |
|                  +-----------------------------+-----------------------------+                    |
|                  |                             |                             |                    |
|                  v                             v                             v                    |
|  +---------------+---------------+  +----------+----------+  +---------------+---------------+    |
|  |       SimulatorService        |  |     RoleService     |  |         AlertsService         |    |
|  | - 1 Hz Drift-Compensated Loop |  | - Socket Lock Map   |  | - Geofence Breaches           |    |
|  | - Ship Physics & Status       |  | - Disconnect Hooks  |  | - Proximity Warnings (<2km)   |    |
|  | - Directives Engine           |  | - Broadcast Sync    |  | - Deduplication & Auto-Resolve|    |
|  +---------------+---------------+  +---------------------+  +-------------------------------+    |
|                  |                                                                                |
|                  v                                                                                |
|  +---------------+---------------+                                                                |
|  |      ShipRoutingService       |                                                                |
|  | - A* Grid Pathfinding Engine  |                                                                |
|  | - Turf.js 0.2km Safety Buffer |                                                                |
|  | - Fresh Nav-Graph on Startup  |                                                                |
|  +-------------------------------+                                                                |
+---------------------------------------------------------------------------------------------------+
```

---

### Backend Core (`backend/`)

- **Framework**: Built with **NestJS 11** using modular dependency injection (`SimulatorModule`, `ShipRoutingModule`, `PortsModule`, `CoordinatesModule`).
- **Real-Time Gateway (`src/simulator/simulator.gateway.ts`)**: Socket.IO 4.8 server handling bi-directional event streaming with CORS enabled. Subscribes to internal RxJS event streams (`fleetUpdate$`, `alert$`) and broadcasts snapshots to connected clients.
- **Drift-Compensated 1 Hz Game Loop (`src/simulator/simulator.service.ts`)**:
  - Simulates physical movement across waypoints along calculated trajectories.
  - Mitigates JavaScript event-loop drift by calculating `drift = now - expectedNextTick` on each cycle and dynamically tuning the subsequent `setTimeout` delay (`Math.max(0, 1000 - drift)`).
- **A\* Pathfinding & Safety Margins (`src/ship-routing/ship-routing.service.ts` & `src/utils/geoMath.ts`)**:
  - Builds an in-memory grid of navigable water nodes from `data/fleet.json` on startup.
  - Each restricted zone gets a 0.2 km safety buffer. Grid nodes inside a zone and edges crossing one are removed, and ships whose route is affected switch to `REROUTING` while new routes are computed in the background.
  - Ships with no safe route become `STRANDED` and are retried whenever the zones change.
- **Automated Collision & Geofence Alert Pipeline (`src/simulator/alerts/alerts.service.ts`)**:
  - **Geofence Breaches**: Tests ship coordinates against all active restricted polygons using ray-casting (`isPointInZone`).
  - **Proximity Warnings**: Calculates Haversine distances across all unique ship pairs ($O(n^2)$ matrix over 15 vessels). Ships within 2.0 km trigger a `PROXIMITY_WARNING`.
  - **Stranded and fuel alerts** use the same pipeline.
  - Geofence alerts stay active after the ship leaves, until someone acknowledges or resolves them. Other alerts resolve when their cause ends.
- **In-Memory Role Locking (`src/simulator/roles/role.service.ts`)**:
  - Tracks client socket assignments. Rejects duplicate claims with structured errors and returns the freshest role availability state.
  - The gateway checks the role on every command: only Command can control the simulator, zones and ships, and captains can only handle alerts about their own ship.
  - Implements `OnGatewayDisconnect` to automatically unlock roles when a socket disconnects, broadcasting updated states immediately.

---

### Frontend Core (`frontend/`)

- **Framework**: **Next.js 16 (App Router)** with **React 19** and **TypeScript 5**.
- **Interactive Map Engine (`src/components/mapCanvas.tsx`)**:
  - Rendered via **Leaflet 1.9** and **React-Leaflet 5**, dynamically imported with SSR disabled.
  - Renders vector layers:
    - Bounding box and ocean navigable water polygons.
    - Port coordinates with labeled tooltips.
    - 15 ship markers displaying vessel names, status badges, dynamic rotational headings, and path polylines.
  - Integrated **Leaflet-Draw (`EditControl`)**: Lets Command draw, edit and delete exclusion zones. The backend holds the zones and broadcasts them to every client.
- **State Management (Zustand 5)**:
  - `useFleetStore`: Manages the Socket.IO client instance, connection states, 1 Hz fleet telemetry snapshots, selected ship selection, and simulation start/stop controls.
  - `useRoleStore`: Tracks local session role (`COMMAND`, `CAPTAIN`), assigned vessel ID, and server role availability snapshots (`serverRoleState`).
  - `useAlertStore`: Manages active and acknowledged alerts received via real-time socket events.
  - `useCoordinatesStore`: Stores bounding box, port definitions, and navigable water polygons fetched on initialization.
- **Scoped Operational Views & Route Protection (`src/app/fleet/layout.tsx` & `src/components/Sidebar.tsx`)**:
  - Route guard redirects unauthenticated users or users without a claimed role back to `/`.
  - **Command Mode**: Displays full fleet telemetry in the sidebar, zone drawing tools on the map, and the full Command Controls panel.
  - **Captain Mode**: Restricts sidebar telemetry strictly to the assigned vessel, provides read-only visibility into exclusion zones, and hides fleet-wide controls.
- **Styling & UI Components**: Built with **Tailwind CSS v4**, **Radix UI**, **Lucide React** icons, and **Sonner** notifications for responsive alerts and toast confirmations.

---

## 3. Getting Started / Installation

### Prerequisites

- **Node.js**: `v20.x` or higher recommended (`v18.x` minimum)
- **Package Manager**: `npm` (v9+) or `pnpm`
- **Network Ports**:
  - `4000`: Backend REST & WebSocket Gateway
  - `3000`: Frontend Next.js Web Application

---

### Step 1: Clone the Repository

```bash
git clone https://github.com/Az-en/Ship_simulator
cd Ship_simulator
```

---

### Step 2: Install Dependencies & Configure Backend

1. Navigate to the backend directory:
   ```bash
   cd backend
   npm install
   ```

2. Verify backend configuration files in `backend/data/`:
   - `fleet.json` (Fleet configurations, bounding box, ports, water boundaries)

3. Start the backend development server:
   ```bash
   npm run start:dev
   ```
   *The backend will boot on `http://localhost:4000` and `ws://localhost:4000`.*

4. Optional environment variables, set in the shell before starting (the backend does not load `.env` files):

   | Variable | Default | Meaning |
   | :--- | :--- | :--- |
   | `PORT` | `4000` | HTTP and WebSocket port |
   | `SIM_TIME_SCALE` | `60` | Simulated seconds per real second (`1` is real time) |
   | `FUEL_TONS_PER_NM` | `5` | Fuel burned per nautical mile |

---

### Step 3: Install Dependencies & Configure Frontend

1. Open a new terminal and navigate to the frontend directory:
   ```bash
   cd frontend
   npm install
   ```

2. Only if the backend is not on `http://localhost:4000`, create `frontend/.env`:
   ```env
   NEXT_PUBLIC_BACKEND_URL="http://localhost:4000"
   ```

3. Start the frontend Next.js development server:
   ```bash
   npm run dev
   ```
   *The web application will be accessible at `http://localhost:3000`.*

---

### Assumptions

- **Time scale:** ships keep their official speeds in knots, but the simulation runs 60 times faster than real time by default so voyages finish in minutes.
- **Fuel:** ships burn a fixed 5 tons per nautical mile. With the official fleet, only MV-7 lacks the fuel to reach its port.
- **Navigable water:** one point of the supplied polygon is moved from `[26.5, 56.4]` to `[26.8, 56.75]`. In the original, the two shores cross at the Strait of Hormuz and leave 11 of the 15 ships with no route. The original is kept in `backend/data/originalData.json`.
- **Roles:** a role belongs to one browser connection. Refreshing the page releases it.
- **Waypoints:** a ship diverted to a waypoint sails through it, then continues to its port. If a new zone makes the waypoint unreachable, the ship heads straight for its port.
- **Alarm:** critical alerts (zone breaches, stranded ships and empty tanks) sound every 5 seconds until acknowledged or resolved. Warnings sound once.
- **Movement:** markers glide to each reported position, so they trail the server by up to a second. After a delay they catch up at no more than 1.2 times the ship's speed; after more than 10 seconds without updates they are repositioned.
- **Weather** is not simulated.

---

## 4. Usage & Operator Workflows

### 1. Role Selection (`http://localhost:3000`)

Upon opening the application, operators land on the Role Selection screen:
- **Command Center**: Claim global fleet command. If another operator is already active as Commander, the card dynamically reflects `Unavailable — Active Commander` and disables entry.
- **Captain**: Select an assigned vessel from the dropdown (e.g. `MV-1 (Aurora)`). Ships with active captains are marked `• Captained` and disabled.
- Clicking **Click to Enter** or **Access Board** claims the role on the backend via WebSocket and redirects to `/fleet`.

```
+-----------------------------------------------------------------------------------+
|                                  COMMAND CENTRE                                   |
|               Select your role to access the fleet management system              |
|                                                                                   |
|        +--------------------------+        +--------------------------+           |
|        |      COMMAND CENTER      |        |         CAPTAIN          |           |
|        |                          |        |                          |           |
|        | Full Fleet Supervision   |        | Assigned Vessel:         |           |
|        | Issue Directives         |        | [ MV-1 (Aurora)      v ] |           |
|        | Draw Exclusion Zones     |        |                          |           |
|        |                          |        |                          |           |
|        | [AVAILABLE - CLICK ENTER]|        |      [ ACCESS BOARD ]    |           |
|        +--------------------------+        +--------------------------+           |
+-----------------------------------------------------------------------------------+
```

---

### 2. Tactical Operations Dashboard (`http://localhost:3000/fleet`)

Once logged in, the primary operational console mounts:
- **Top Navigation Bar**:
  - Displays session role badge (`COMMAND` or `CAPTAIN — Ship Name (ID)`).
  - Simulator control (`Start Simulator` / `Pause Simulator`, Command only).
  - Socket Link Health Indicator (`Link Secure` with real-time heartbeat animation).
  - UTC / Zulu Clock display.
  - Mute button for alert sounds, which affects only that browser.
  - **Log Out** button: cleanly releases the socket role lock on the backend and returns to the home screen.
- **Interactive Ocean Map Canvas**:
  - Vessel markers that glide between the server's 1 Hz updates.
  - Polyline routes illustrating active navigational waypoints to destination ports.
  - Draw toolbar (top-right of map, Command only): draw a restricted zone, or edit and delete existing ones.
- **Sidebar Telemetry & Control Panel**:
  - **Fleet Overview**: List of all vessels with live status badges (`NORMAL`, `REROUTING`, `STOPPED`, `DISTRESSED`, `ARRIVED`, `STRANDED`, `INSUFFICIENT_FUEL`, `OUT_OF_FUEL`).
  - **Vessel Details**: Real-time telemetry for selected vessel (Speed, Heading, Fuel gauge, Cargo, Lat/Long coordinates).
  - **Command Controls** (Command role only):
    - **Hold Position**: Dispatches `DirectiveStop`, commanding the vessel to halt.
    - **Resume**: Dispatches `DirectiveResume`, clearing hold state and resuming transit.
    - **Set Course**: Select an alternative destination port from the dropdown and click **Set Course** to command a dynamic recalculation via `DirectiveNewCourse`. This cancels any waypoint.
    - **Set Waypoint**: Click the button, then a point on the map, to send the vessel through it via `DirectiveWaypoint`. Esc cancels.
- **Real-Time Alerts Tray (Bottom Panel)**:
  - Displays `GEOFENCE_BREACH`, `PROXIMITY_WARNING`, `STRANDED` and `FUEL` alerts. Captains see those about their own ship.
  - Action buttons to **Acknowledge** or **Resolve** specific alerts.

---

## 5. API & WebSocket Specifications

### REST Endpoints (`http://localhost:4000`)

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/coordinates/boundingBox` | Retrieves simulation geographic bounding box coordinates |
| `GET` | `/coordinates/navigableWater` | Retrieves polygon arrays defining navigable ocean boundaries |
| `GET` | `/coordinates/ports` | Retrieves list of ports, identifiers, and geographic locations |
| `GET` | `/coordinates/Ships` | Retrieves baseline fleet ship configuration array |
| `GET` | `/simulator/alerts` | Returns active alerts (append `?all=true` for full history) |
| `GET` | `/simulator/zones` | Returns currently active restricted zones |

---

### WebSocket Interface (`ws://localhost:4000`)

The REST API is read-only. Changes go through these events, which check the sender's role and answer with `{ error }` if refused.

#### Client-Emitted Events

```typescript
// Start / Stop Game Loop
socket.emit("startSimulator", {});
socket.emit("stopSimulator", {});

// Role Locking & Session
socket.emit("getRoleState", {});
socket.emit("claimRole", { role: "COMMAND" }, (res) => { /* { success, error } */ });
socket.emit("claimRole", { role: "CAPTAIN", shipId: "MV-1" }, (res) => { /* ... */ });
socket.emit("releaseRole", {});

// Operator Directives
socket.emit("DirectiveStop", { shipId: "MV-1" });
socket.emit("DirectiveResume", { shipId: "MV-1" });
socket.emit("DirectiveNewCourse", { shipId: "MV-1", portId: "SOH-1" });
socket.emit("DirectiveWaypoint", { shipId: "MV-1", lat: 26.0, lng: 53.5 });

// Restricted Zones & Alerts
socket.emit("NewRestrictidArea", {
  id: "zone-alpha",
  name: "Hazard Zone",
  coordinates: [{ lat: 24.5, long: 54.1 }, { lat: 24.6, long: 54.1 }, { lat: 24.5, long: 54.3 }]
});
socket.emit("UpdateRestrictedArea", { id: "zone-alpha", coordinates: [/* ... */] });
socket.emit("DeleteRestrictedArea", { id: "zone-alpha" });
socket.emit("getAlerts", {});
socket.emit("acknowledgeAlert", { alertId: "alert-123" });
socket.emit("resolveAlert", { alertId: "alert-123" });
```

#### Server-Broadcast Events

| Event | Payload | Frequency / Trigger |
| :--- | :--- | :--- |
| `initialState` | `{ ships, zones, alerts, roleState, running, timeScale }` | Sent to each client when it connects |
| `fleetUpdate` | `ShipConfig[]` | Every second while the simulator runs, and after directives and reroutes. `path` is included only when it changed |
| `zones` | `RestrictedZone[]` | Broadcast whenever a zone is added, edited or deleted |
| `simulatorState` | `{ running }` | Broadcast when the simulator starts or stops |
| `alert` | `Alert` | Broadcast immediately when an alert is created, updated, or resolved |
| `alerts` | `Alert[]` | Broadcast with full active alerts array on any alert state change |
| `roleState` | `RoleState` | Broadcast to all clients whenever any role is claimed, released, or dropped |

---

## 6. Development, Testing & Verification

### Running Backend Tests

Navigate to `backend/` to run unit and integration tests:

```bash
cd backend

# Run all unit tests serially
npx jest --runInBand

# Run specific domain test suites
npx jest src/simulator/roles/role.service.spec.ts
npx jest src/simulator/alerts/alerts.service.spec.ts
npx jest src/simulator/simulator.gateway.spec.ts
npx jest src/simulator/simulator.service.spec.ts

# Run with test coverage report
npm run test:cov
```

### Running Frontend Validation

Navigate to `frontend/` to run linting and type-checking:

```bash
cd frontend

# Run ESLint validation
npm run lint

# Verify Next.js production build compilation
npm run build
```

---

## 7. Complete Project Directory Layout

```
Ship_simulator/
├── backend/                                # NestJS Simulation Server
│   ├── data/
│   │   ├── fleet.json                      # Workspace boundaries, ports, 15 ships
│   │   └── originalData.json               # Original baseline dataset
│   ├── docs/
│   │   ├── backend_audit.md                # Feature audit & requirement matrix
│   │   └── role_locking_plan.md            # Role-locking architecture spec
│   ├── src/
│   │   ├── coordinates/                    # REST controllers for map boundaries
│   │   │   ├── coordinates.controller.ts
│   │   │   └── coordinates.module.ts
│   │   ├── ports/                          # Port resolution services
│   │   │   ├── ports.service.ts
│   │   │   └── ports.module.ts
│   │   ├── ship-routing/                   # A* search & grid calculation
│   │   │   ├── ship-routing.service.ts
│   │   │   └── ship-routing.module.ts
│   │   ├── simulator/                      # Core simulation engine
│   │   │   ├── alerts/                     # Geofence & proximity alert system
│   │   │   │   ├── alert.model.ts
│   │   │   │   ├── alerts.service.ts
│   │   │   │   └── alerts.service.spec.ts
│   │   │   ├── roles/                      # In-memory exclusive role locks
│   │   │   │   ├── role.service.ts
│   │   │   │   └── role.service.spec.ts
│   │   │   ├── ship/                       # Ship physics model & status enums
│   │   │   │   └── ship.model.ts
│   │   │   ├── simulator.controller.ts     # REST endpoints for controls & alerts
│   │   │   ├── simulator.gateway.ts        # Socket.IO WebSocket gateway
│   │   │   ├── simulator.service.ts        # 1 Hz tick loop & directives handler
│   │   │   └── simulator.module.ts
│   │   ├── utils/                          # Turf buffering & geo-distance math
│   │   │   ├── convertPolygonToGrid.ts
│   │   │   └── geoMath.ts
│   │   ├── app.module.ts
│   │   └── main.ts                         # Server bootstrap (Port 4000)
│   ├── test/                               # E2E test suites
│   ├── package.json
│   └── tsconfig.json
│
├── frontend/                               # Next.js Command Centre Client
│   ├── public/                             # Static assets & icons
│   ├── src/
│   │   ├── api/                            # Axios REST API client & helpers
│   │   │   ├── apiClient.ts
│   │   │   └── coordinates.ts
│   │   ├── app/                            # Next.js App Router pages
│   │   │   ├── fleet/                      # Scoped dashboard (/fleet)
│   │   │   │   ├── layout.tsx              # Route protection & common layout
│   │   │   │   └── page.tsx                # Tactical Map canvas page
│   │   │   ├── globals.css                 # Global styling & Tailwind directives
│   │   │   ├── init.tsx                    # Global socket & coordinate bootstrap
│   │   │   ├── layout.tsx                  # Root HTML shell & sonner provider
│   │   │   └── page.tsx                    # Role selection landing screen (/)
│   │   ├── components/                     # Tactical UI components
│   │   │   ├── ui/                         # Radix & Shadcn UI primitives
│   │   │   ├── alerts-panel.tsx            # Bottom alerts triage drawer
│   │   │   ├── command-controls-panel.tsx  # Directives control panel
│   │   │   ├── fleet-panel.tsx             # Fleet overview list
│   │   │   ├── mapCanvas.tsx               # Leaflet map & drawing controls
│   │   │   ├── ship-card.tsx               # Individual vessel card item
│   │   │   ├── ship-details-panel.tsx      # Selected vessel telemetry display
│   │   │   ├── Sidebar.tsx                 # Right-hand operations drawer
│   │   │   ├── status-badge.tsx            # Ship status visual pill
│   │   │   └── topBar.tsx                  # Header bar, links, clock & logout
│   │   ├── stores/                         # Zustand state management
│   │   │   ├── alertStore.ts               # Alert state management
│   │   │   ├── coordinatesStore.ts         # Map boundaries & port coordinates
│   │   │   ├── fleetStore.ts               # Socket connection & fleet telemetry
│   │   │   └── role.ts                     # Session role & availability state
│   │   └── types/                          # TypeScript interface definitions
│   │       ├── alert.ts
│   │       ├── coordinates.ts
│   │       └── ship.ts
│   ├── package.json
│   └── tsconfig.json
│
└── README.md                               # Root Project Documentation
```
