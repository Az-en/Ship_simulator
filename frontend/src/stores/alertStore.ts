import { create } from "zustand";
import { toast } from "sonner";
import { playAlarm, playChime } from "@/lib/alert-sound";
import { Alert, AlertSeverity, AlertStatus } from "@/types/alert";
import { sendToServer } from "./fleetStore";
import { useRoleStore } from "./role";

interface AlertState {
  /** Active and acknowledged alerts */
  alerts: Alert[];
  isMuted: boolean;
  toggleMuted: () => void;
  setAlerts: (alerts: Alert[]) => void;
  addOrUpdateAlert: (alert: Alert) => void;
  acknowledgeAlert: (alertId: string) => void;
  resolveAlert: (alertId: string) => void;
}

/** Captains only deal with alerts about their own ship. */
export function isAlertVisible(alert: Alert, captainShipId: string | null) {
  if (!captainShipId) return true;
  return (alert.shipIds ?? [alert.shipId]).includes(captainShipId);
}

function notify(alert: Alert, isMuted: boolean) {
  const { role, captainShipId } = useRoleStore.getState();
  if (!isAlertVisible(alert, captainShipId)) return;

  const isCritical = alert.severity === AlertSeverity.CRITICAL;
  if (isCritical) toast.error(alert.message);
  else toast.warning(alert.message);

  if (role && !isMuted) void (isCritical ? playAlarm() : playChime());
}

export const useAlertStore = create<AlertState>()((set, get) => ({
  alerts: [],
  isMuted: false,

  toggleMuted: () => set(({ isMuted }) => ({ isMuted: !isMuted })),

  setAlerts: (alerts) => set({ alerts: [...alerts].reverse() }), // newest first

  addOrUpdateAlert: (alert) => {
    const { alerts, isMuted } = get();
    if (alert.status === AlertStatus.RESOLVED) {
      set({ alerts: alerts.filter((a) => a.id !== alert.id) });
    } else if (alerts.some((a) => a.id === alert.id)) {
      set({ alerts: alerts.map((a) => (a.id === alert.id ? alert : a)) });
    } else {
      set({ alerts: [alert, ...alerts] });
      notify(alert, isMuted);
    }
  },

  // The server broadcasts the result to everyone, including this client
  acknowledgeAlert: (alertId) =>
    void sendToServer("acknowledgeAlert", { alertId }),
  resolveAlert: (alertId) => void sendToServer("resolveAlert", { alertId }),
}));
