"use client";

import { useEffect, useState } from "react";
import { Anchor, LogOut, Radio } from "lucide-react";
import { AlertAlarm } from "@/components/alert-alarm";
import { sendToServer, useFleetStore } from "@/stores/fleetStore";
import { Role, useRoleStore } from "@/stores/role";

function UtcClock() {
  const [time, setTime] = useState("--:--:--");

  useEffect(() => {
    const timer = setInterval(
      () => setTime(new Date().toISOString().slice(11, 19)),
      1000,
    );
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="flex flex-col items-end justify-center leading-none">
      <span className="text-xl text-white font-mono font-bold tracking-wider">
        {time}
      </span>
      <span className="text-[10px] text-gray-500 font-bold tracking-widest mt-1">
        UTC · ZULU
      </span>
    </div>
  );
}

export default function TopBar() {
  const role = useRoleStore((state) => state.role);
  const captainShipId = useRoleStore((state) => state.captainShipId);
  const releaseRole = useRoleStore((state) => state.releaseRole);
  const isConnected = useFleetStore((state) => state.isConnected);
  const isRunning = useFleetStore((state) => state.isRunning);
  const captainShipName = useFleetStore(
    (state) => state.fleetUpdates.find((s) => s.shipId === captainShipId)?.name,
  );
  const isCommand = role === Role.COMMAND;

  return (
    <div className="h-16 w-full flex items-center justify-between bg-gray-950 border-b border-gray-800 px-6">
      <div className="flex items-center gap-2">
        <Anchor className="h-6 w-6 text-emerald-400" />
        <span className="text-white font-semibold text-lg tracking-wider">
          FleetOS
        </span>
      </div>

      <div className="flex items-center gap-6">
        {isCommand && (
          <button
            type="button"
            onClick={() =>
              sendToServer(isRunning ? "stopSimulator" : "startSimulator")
            }
            className="px-4 py-1.5 bg-gray-900/50 border border-gray-800 rounded-xl text-sm font-medium hover:bg-gray-800/80 transition-colors"
          >
            {isRunning ? "Pause Simulator" : "Start Simulator"}
          </button>
        )}

        <span
          className={`bg-gray-900/50 border border-gray-800 rounded-xl px-4 py-2 text-xs font-bold uppercase tracking-wider ${isCommand ? "text-blue-400" : "text-orange-400"}`}
        >
          {isCommand
            ? "Command"
            : `Captain: ${captainShipName ?? ""} (${captainShipId})`}
        </span>

        <AlertAlarm />

        <button
          type="button"
          onClick={releaseRole}
          className="flex items-center gap-1.5 px-4 py-1.5 bg-red-950/40 border border-red-900/60 rounded-xl text-sm text-red-400 hover:bg-red-900/40 transition-colors"
        >
          <LogOut className="size-3.5" aria-hidden="true" />
          Log Out
        </button>

        <div className="flex items-center gap-2 bg-gray-900/50 border border-gray-800 rounded-xl px-4 py-2 text-sm font-semibold text-white">
          <Radio
            className={`h-4 w-4 ${isConnected ? "text-emerald-500 animate-pulse" : "text-rose-500"}`}
          />
          <span className={!isConnected ? "text-rose-400" : ""}>
            {isConnected ? "Link Secure" : "Link Not Working"}
          </span>
        </div>

        <UtcClock />
      </div>
    </div>
  );
}
