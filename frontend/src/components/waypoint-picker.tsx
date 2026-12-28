"use client";

import { useEffect } from "react";
import * as L from "leaflet";
import { useMap } from "react-leaflet";
import { toast } from "sonner";
import { sendToServer, useFleetStore } from "@/stores/fleetStore";

const ZONE_TOOL_EVENTS = "draw:drawstart draw:editstart draw:deletestart";

/** While picking is on, the next map click diverts the selected ship there. */
export function WaypointPicker() {
  const map = useMap();
  const isPicking = useFleetStore((state) => state.isPickingWaypoint);
  const setIsPicking = useFleetStore((state) => state.setIsPickingWaypoint);

  // Don't leave picking on after a log out
  useEffect(() => () => setIsPicking(false), [setIsPicking]);

  useEffect(() => {
    if (!isPicking) return;

    const cancel = () => setIsPicking(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    const onClick = async ({ latlng }: L.LeafletMouseEvent) => {
      const { selectedShipId, fleetUpdates } = useFleetStore.getState();
      const ship = fleetUpdates.find((s) => s.shipId === selectedShipId);
      cancel();
      if (!ship) return;
      const { lat, lng } = latlng.wrap();
      const ack = await sendToServer("DirectiveWaypoint", {
        shipId: ship.shipId,
        lat,
        lng,
      });
      if (ack) toast.success(`${ship.name} diverted to the waypoint`);
    };

    const container = map.getContainer();
    container.classList.add("picking-waypoint");
    map.on("click", onClick);
    map.on(ZONE_TOOL_EVENTS, cancel);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      container.classList.remove("picking-waypoint");
      map.off("click", onClick);
      map.off(ZONE_TOOL_EVENTS, cancel);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isPicking, map, setIsPicking]);

  return null;
}
