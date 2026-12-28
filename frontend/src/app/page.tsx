"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useFleetStore } from "@/stores/fleetStore";
import { Role, useRoleStore } from "@/stores/role";

export default function Home() {
  const router = useRouter();
  const ships = useFleetStore((state) => state.fleetUpdates);
  const isConnected = useFleetStore((state) => state.isConnected);
  const claimRole = useRoleStore((state) => state.claimRole);
  const { commandHolder, captainedShips } = useRoleStore(
    (state) => state.serverRoleState,
  );
  const [chosenShipId, setChosenShipId] = useState<string | null>(null);
  const [isClaiming, setIsClaiming] = useState(false);

  // Until the user picks one, offer the first ship without a captain
  const shipId =
    chosenShipId ?? ships.find((s) => !captainedShips[s.shipId])?.shipId ?? "";
  const canClaim = isConnected && !isClaiming;
  const isCommandTaken = commandHolder !== null;
  const isShipTaken = shipId in captainedShips;

  const enterAs = async (role: Role, captainShipId?: string) => {
    setIsClaiming(true);
    const claimed = await claimRole(role, captainShipId);
    setIsClaiming(false);
    if (claimed) router.push("/fleet");
  };

  return (
    <div className="min-h-screen w-full bg-gray-900 flex flex-col items-center justify-center gap-y-6">
      <div className="text-center">
        <h1 className="text-5xl text-white font-bold mb-2">Command Centre</h1>
        <p className="text-gray-400 text-sm tracking-wide">
          {isConnected
            ? "Select your role to access the fleet management system"
            : "Connecting to the server..."}
        </p>
      </div>

      <div className="flex flex-row gap-x-6 w-full max-w-2xl justify-center px-4 items-stretch">
        <button
          type="button"
          disabled={!canClaim || isCommandTaken}
          onClick={() => enterAs(Role.COMMAND)}
          className="flex-1 max-w-xs bg-blue-950/60 hover:bg-blue-900/60 transition-colors duration-200 text-center py-10 px-6 border border-blue-800 rounded-lg text-white font-bold cursor-pointer shadow-lg hover:shadow-blue-900/50 flex flex-col items-center justify-center gap-y-4 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span className="text-blue-400 uppercase tracking-wider">
            Command Center
          </span>
          <span className="text-xs font-normal text-gray-400 normal-case leading-relaxed">
            Monitor and coordinate the entire commercial fleet. Draw exclusion
            zones, set new courses, and respond to distress signals.
          </span>
          {isCommandTaken && (
            <span className="text-xs text-rose-400">
              Unavailable: another user is in command
            </span>
          )}
        </button>

        <div className="flex-1 max-w-xs bg-orange-950/40 border border-orange-900/80 rounded-lg text-white p-6 flex flex-col justify-between shadow-lg hover:shadow-orange-900/20 transition-all">
          <div className="text-center font-bold text-orange-400 uppercase tracking-wider mb-2">
            Captain
          </div>
          <div className="text-xs text-gray-400 text-center mb-6 leading-relaxed">
            Command your individual vessel. Receive navigation directives and
            raise distress alerts.
          </div>

          <div className="w-full mb-6">
            <label
              htmlFor="captain-ship"
              className="text-[10px] text-orange-300 font-bold tracking-widest mb-1.5 block text-left uppercase font-mono"
            >
              Assigned Vessel
            </label>
            <select
              id="captain-ship"
              value={shipId}
              onChange={(e) => setChosenShipId(e.target.value)}
              className="w-full bg-gray-900/80 border border-orange-900/60 rounded-lg px-3 py-2.5 text-sm text-orange-100 focus:outline-none focus:border-orange-500 cursor-pointer"
            >
              {ships.map((ship) => (
                <option
                  key={ship.shipId}
                  value={ship.shipId}
                  disabled={ship.shipId in captainedShips}
                  className="bg-gray-950 text-orange-100"
                >
                  {ship.name} ({ship.shipId})
                  {ship.shipId in captainedShips ? " - Captained" : ""}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={!canClaim || !shipId || isShipTaken}
            onClick={() => enterAs(Role.CAPTAIN, shipId)}
            className="w-full bg-orange-600 hover:bg-orange-500 transition-colors duration-200 py-2.5 rounded-lg font-bold text-sm cursor-pointer shadow-md hover:shadow-orange-600/30 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isShipTaken ? "Already captained" : "Access Board"}
          </button>
        </div>
      </div>
    </div>
  );
}
