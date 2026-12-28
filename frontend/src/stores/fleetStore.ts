import { create } from "zustand";
import { io, Socket } from "socket.io-client";
import { toast } from "sonner";
import { BACKEND_URL } from "@/lib/config";
import { Alert } from "@/types/alert";
import { RestrictedZone } from "@/types/coordinates";
import { BackendShipPayload, ShipConfig, Status } from "@/types/ship";
import { useAlertStore } from "./alertStore";
import { ServerRoleState, useRoleStore } from "./role";

/** Sent once per connection, so a new client matches everyone else. */
interface InitialState {
  ships: BackendShipPayload[];
  zones: RestrictedZone[];
  alerts: Alert[];
  roleState: ServerRoleState;
  running: boolean;
  timeScale: number;
}

interface FleetState {
  socket: Socket | null;
  fleetUpdates: ShipConfig[];
  restrictedZones: RestrictedZone[];
  isConnected: boolean;
  isRunning: boolean;
  timeScale: number; // simulated seconds per real second
  selectedShipId: string | null;
  isPickingWaypoint: boolean; // the next map click sets a waypoint
  initSocket: () => void;
  setSelectedShipId: (id: string | null) => void;
  setIsPickingWaypoint: (isPicking: boolean) => void;
}

function toShip(incoming: BackendShipPayload, previous?: ShipConfig): ShipConfig {
  return {
    ...incoming,
    position: [incoming.position.lat, incoming.position.long],
    // The server only repeats a path when it changes
    path: incoming.path === undefined ? previous?.path : incoming.path,
    status: incoming.status.toUpperCase() as Status,
  };
}

export const useFleetStore = create<FleetState>()((set, get) => ({
  socket: null,
  fleetUpdates: [],
  restrictedZones: [],
  isConnected: false,
  isRunning: false,
  timeScale: 1,
  selectedShipId: null,
  isPickingWaypoint: false,

  setSelectedShipId: (id) =>
    set({ selectedShipId: id, isPickingWaypoint: false }),
  setIsPickingWaypoint: (isPickingWaypoint) => set({ isPickingWaypoint }),

  initSocket: () => {
    if (get().socket) return;

    const socket = io(BACKEND_URL, {
      reconnectionDelay: 2000,
      reconnectionDelayMax: 10000,
    });

    socket.on("connect", () => set({ isConnected: true }));
    socket.on("disconnect", () => set({ isConnected: false }));

    socket.on("initialState", (state: InitialState) => {
      set({
        fleetUpdates: state.ships.map((ship) => toShip(ship)),
        restrictedZones: state.zones,
        isRunning: state.running,
        timeScale: state.timeScale,
      });
      useAlertStore.getState().setAlerts(state.alerts);
      useRoleStore.getState().setServerRoleState(state.roleState);
      void useRoleStore.getState().reclaimRole();
    });

    socket.on("fleetUpdate", (ships: BackendShipPayload[]) =>
      set(({ fleetUpdates }) => {
        const previous = new Map(fleetUpdates.map((s) => [s.shipId, s]));
        return {
          fleetUpdates: ships.map((s) => toShip(s, previous.get(s.shipId))),
        };
      }),
    );
    socket.on("zones", (restrictedZones: RestrictedZone[]) =>
      set({ restrictedZones }),
    );
    socket.on("simulatorState", ({ running }: { running: boolean }) =>
      set({ isRunning: running }),
    );
    socket.on("roleState", (state: ServerRoleState) =>
      useRoleStore.getState().setServerRoleState(state),
    );
    socket.on("alert", (alert: Alert) =>
      useAlertStore.getState().addOrUpdateAlert(alert),
    );
    socket.on("alerts", (alerts: Alert[]) =>
      useAlertStore.getState().setAlerts(alerts),
    );

    set({ socket });
  },
}));

/**
 * Sends a command and waits for the server's answer. Shows a toast and
 * resolves to null if the command was refused or could not be delivered.
 */
export async function sendToServer<T extends object = object>(
  event: string,
  data: object = {},
): Promise<T | null> {
  const { socket } = useFleetStore.getState();
  if (!socket?.connected) {
    toast.error("Not connected to the server");
    return null;
  }
  try {
    const ack: T & { error?: string } = await socket
      .timeout(5000)
      .emitWithAck(event, data);
    if (ack.error) {
      toast.error(ack.error);
      return null;
    }
    return ack;
  } catch {
    toast.error("The server did not respond");
    return null;
  }
}
