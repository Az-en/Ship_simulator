"use client";

import { MousePointerClick } from "lucide-react";
import { STATUS_META } from "@/lib/ship-status";
import { ShipConfig } from "@/types/ship";
import { useCoordinatesStore } from "@/stores/coordinatesStore";

function Field({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] uppercase tracking-wider text-slate-500">
        {label}
      </span>
      <span
        className={`text-xs text-slate-200 ${mono ? "font-mono tabular-nums" : "font-medium"}`}
      >
        {value}
      </span>
    </div>
  );
}

export function ShipDetailsPanel({ ship }: { ship: ShipConfig | null }) {
  const ports = useCoordinatesStore((state) => state.ports);

  if (!ship) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-md border border-dashed border-slate-800 bg-slate-950/20 px-4 py-8 text-center">
        <MousePointerClick
          className="size-5 text-slate-600 animate-pulse"
          aria-hidden="true"
        />
        <p className="text-xs text-slate-500 text-pretty">
          Select a vessel on the map or fleet list to inspect details.
        </p>
      </div>
    );
  }

  const statusMeta = STATUS_META[ship.status];
  const Icon = statusMeta.icon;

  const destPort = ports.find(
    (p) => p.id === ship.destination || p.name === ship.destination,
  );
  const destLabel = destPort
    ? `${destPort.name} (${destPort.id})`
    : ship.destination;

  return (
    <div className="flex flex-col gap-3 rounded-md border border-slate-800 bg-slate-950/50 p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">{ship.name}</h3>
          <p className="font-mono text-[11px] text-slate-500">{ship.shipId}</p>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${statusMeta.text} ${statusMeta.badge}`}
        >
          <Icon className="size-3" aria-hidden="true" />
          {statusMeta.label}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-slate-800 pt-3">
        <Field label="Cargo" value={ship.cargo} />
        <Field label="Speed" value={`${ship.speed} kn`} mono />
        <Field label="Heading" value={`${ship.heading}°`} mono />
        <Field
          label="Destination"
          value={ship.waypoint ? `${destLabel} via waypoint` : destLabel}
        />
        <Field label="Fuel Remaining" value={`${ship.fuel.toLocaleString("en")} t`} mono />
        <Field
          label="Fuel to Destination"
          value={ship.canReachDestination ? "Sufficient" : "Not enough"}
        />
        <Field
          label="Latitude"
          value={`${ship.position[0].toFixed(4)}° N`}
          mono
        />
        <Field
          label="Longitude"
          value={`${ship.position[1].toFixed(4)}° E`}
          mono
        />
      </div>
    </div>
  );
}
