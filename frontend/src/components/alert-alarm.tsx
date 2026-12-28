"use client";

import { useEffect } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { playAlarm } from "@/lib/alert-sound";
import { isAlertVisible, useAlertStore } from "@/stores/alertStore";
import { useRoleStore } from "@/stores/role";
import { AlertSeverity, AlertStatus } from "@/types/alert";

const REPEAT_MS = 5000;

/**
 * Mute button that also repeats the alarm until every critical alert has been
 * acknowledged or resolved. alertStore plays the first sound of each alert.
 */
export function AlertAlarm() {
  const captainShipId = useRoleStore((state) => state.captainShipId);
  const isMuted = useAlertStore((state) => state.isMuted);
  const toggleMuted = useAlertStore((state) => state.toggleMuted);
  const isAlarming = useAlertStore((state) =>
    state.alerts.some(
      (alert) =>
        alert.severity === AlertSeverity.CRITICAL &&
        alert.status === AlertStatus.ACTIVE &&
        isAlertVisible(alert, captainShipId),
    ),
  );

  useEffect(() => {
    if (!isAlarming || isMuted) return;
    const timer = setInterval(() => void playAlarm(), REPEAT_MS);
    return () => clearInterval(timer);
  }, [isAlarming, isMuted]);

  const Icon = isMuted ? VolumeX : Volume2;
  const label = isMuted ? "Unmute alert sounds" : "Mute alert sounds";

  return (
    <button
      type="button"
      onClick={toggleMuted}
      aria-label={label}
      title={label}
      className={`p-2 border rounded-xl transition-colors ${
        isAlarming && !isMuted
          ? "bg-red-950/40 border-red-900/60 text-red-400 animate-pulse"
          : "bg-gray-900/50 border-gray-800 text-gray-300 hover:bg-gray-800/80"
      }`}
    >
      <Icon className="size-4" aria-hidden="true" />
    </button>
  );
}
