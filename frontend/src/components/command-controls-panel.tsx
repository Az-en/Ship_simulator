"use client";

import { useState } from "react";
import {
  MapPin,
  Milestone,
  Hand,
  Waypoints,
  ChevronDown,
  Lock,
  Play,
} from "lucide-react";
import { PORTS as FALLBACK_PORTS } from "@/lib/fleet-data";
import { ShipConfig, Status } from "@/types/ship";
import { sendToServer, useFleetStore } from "@/stores/fleetStore";
import { useCoordinatesStore } from "@/stores/coordinatesStore";
import { toast } from "sonner";

interface CommandControlsPanelProps {
  selectedShipId?: string | null;
  ship: ShipConfig | null;
  readOnly?: boolean;
}

export function CommandControlsPanel({
  selectedShipId,
  ship,
  readOnly,
}: CommandControlsPanelProps) {
  const backendPorts = useCoordinatesStore((state) => state.ports);

  // Normalize port list from coordinates store or fallback
  const portsList =
    backendPorts && backendPorts.length > 0
      ? backendPorts
      : FALLBACK_PORTS.map((p) => ({
          id: p.code,
          name: p.name,
          position: [p.lat, p.lng] as [number, number],
        }));

  const effectiveShipId = selectedShipId ?? ship?.shipId ?? null;
  const disabled = !effectiveShipId || readOnly;

  const [selectedPort, setSelectedPort] = useState(ship?.destination ?? "");

  const isPicking = useFleetStore((state) => state.isPickingWaypoint);
  const setIsPicking = useFleetStore((state) => state.setIsPickingWaypoint);

  const shipName = ship?.name || effectiveShipId;

  const sendDirective = async (
    event: string,
    data: object,
    description: string,
  ) => {
    const ack = await sendToServer(event, { shipId: effectiveShipId, ...data });
    if (ack) toast.success(`${description} for ${shipName}`);
  };

  const handleHoldPosition = () => {
    if (ship?.status === Status.STOPPED) {
      toast.info("Ship already stopped");
      return;
    }
    void sendDirective("DirectiveStop", {}, "Hold position");
  };

  const handleResumeCourse = () => {
    if (ship?.status === Status.NORMAL) {
      toast.info(`${shipName} is already on course`);
      return;
    }
    void sendDirective("DirectiveResume", {}, "Resume course");
  };

  const handleSetCourse = () => {
    const portName =
      portsList.find((p) => p.id === selectedPort)?.name || selectedPort;
    // Setting the same port again cancels a waypoint
    if (selectedPort === ship?.destination && !ship.waypoint) {
      toast.info(`${shipName} is already assigned to ${portName}`);
      return;
    }
    void sendDirective(
      "DirectiveNewCourse",
      { portId: selectedPort },
      `Course set to ${portName}`,
    );
  };

  if (readOnly) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-dashed border-slate-800 bg-slate-950/20 px-3 py-3 text-xs text-slate-500">
        <Lock className="size-4 shrink-0" aria-hidden="true" />
        <span className="text-pretty">
          Command directives are disabled in Captain mode.
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Active Vessel Indicator */}
      <div className="flex items-center justify-between text-[11px] font-mono">
        <span className="text-slate-500 uppercase tracking-wider">
          Target Vessel:
        </span>
        <span
          className={`font-semibold px-1.5 py-0.5 rounded ${
            effectiveShipId
              ? "bg-blue-950/60 border border-blue-800/60 text-blue-300"
              : "bg-slate-900 border border-slate-800 text-slate-500"
          }`}
        >
          {effectiveShipId
            ? `${ship?.name ? `${ship.name} (${effectiveShipId})` : effectiveShipId}`
            : "No Vessel Selected"}
        </span>
      </div>

      {/* New destination */}
      <div className="flex flex-col gap-1.5">
        <label className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold font-mono">
          New Destination
        </label>
        <div className="relative">
          <MapPin className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-500" />
          <select
            disabled={disabled}
            value={selectedPort}
            onChange={(e) => setSelectedPort(e.target.value)}
            className="w-full appearance-none rounded-md border border-slate-800 bg-slate-950/40 py-2 pl-8 pr-8 text-xs text-slate-200 outline-none focus:border-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value="" disabled>
              Select port…
            </option>
            {portsList.map((p) => (
              <option
                key={p.id}
                value={p.id}
                className="bg-gray-900 text-white"
              >
                {p.name} ({p.id})
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-500" />
        </div>
      </div>

      {/* Action buttons */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={handleSetCourse}
          className="flex items-center justify-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Milestone className="size-3.5" aria-hidden="true" />
          Set Course
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-pressed={isPicking}
          onClick={() => setIsPicking(!isPicking)}
          className={`flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            isPicking
              ? "border-cyan-600 bg-cyan-950/60 text-cyan-300"
              : "border-slate-800 bg-slate-950/40 text-slate-200 hover:bg-slate-900"
          }`}
        >
          <Waypoints className="size-3.5" aria-hidden="true" />
          {isPicking ? "Cancel" : "Set Waypoint"}
        </button>

        {/* Hold Position Button */}
        <button
          type="button"
          disabled={disabled}
          onClick={handleHoldPosition}
          className="flex items-center justify-center gap-1.5 rounded-md border border-amber-900/40 bg-amber-950/20 px-3 py-2 text-xs font-semibold text-amber-400 transition-colors hover:bg-amber-950/40 hover:text-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Hand className="size-3.5" aria-hidden="true" />
          Hold Position
        </button>

        {/* Resume Course Button */}
        <button
          type="button"
          disabled={disabled}
          onClick={handleResumeCourse}
          className="flex items-center justify-center gap-1.5 rounded-md border border-emerald-900/40 bg-emerald-950/20 px-3 py-2 text-xs font-semibold text-emerald-400 transition-colors hover:bg-emerald-950/40 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Play className="size-3.5" aria-hidden="true" />
          Resume Course
        </button>
      </div>

      {isPicking && (
        <p className="text-xs text-cyan-300" role="status">
          Click the map to send {shipName} through that point. Esc cancels.
        </p>
      )}
    </div>
  );
}
