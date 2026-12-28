import { create } from "zustand";
import { sendToServer } from "./fleetStore";

export enum Role {
  COMMAND = "COMMAND",
  CAPTAIN = "CAPTAIN",
}

/** Who holds which role, as broadcast by the server. */
export interface ServerRoleState {
  commandHolder: string | null;
  captainedShips: Record<string, string>; // shipId -> socketId
}

interface RoleState {
  role: Role | null;
  captainShipId: string | null;
  serverRoleState: ServerRoleState;
  setServerRoleState: (state: ServerRoleState) => void;
  /** Claims a role on the server. Resolves to false if it was refused. */
  claimRole: (role: Role, shipId?: string) => Promise<boolean>;
  /** Claims the current role again after the connection was replaced. */
  reclaimRole: () => Promise<void>;
  releaseRole: () => void;
}

export const useRoleStore = create<RoleState>((set, get) => ({
  role: null,
  captainShipId: null,
  serverRoleState: { commandHolder: null, captainedShips: {} },

  setServerRoleState: (serverRoleState) => set({ serverRoleState }),

  claimRole: async (role, shipId) => {
    const ack = await sendToServer("claimRole", { role, shipId });
    if (!ack) return false;
    set({ role, captainShipId: role === Role.CAPTAIN ? (shipId ?? null) : null });
    return true;
  },

  reclaimRole: async () => {
    const { role, captainShipId, claimRole } = get();
    if (!role) return;
    if (!(await claimRole(role, captainShipId ?? undefined))) {
      set({ role: null, captainShipId: null });
    }
  },

  releaseRole: () => {
    void sendToServer("releaseRole");
    set({ role: null, captainShipId: null });
  },
}));
