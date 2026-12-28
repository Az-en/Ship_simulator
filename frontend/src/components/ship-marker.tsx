"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as L from "leaflet";
import { Marker, Tooltip, useMap } from "react-leaflet";
import {
  distanceNm,
  glideSpeed,
  LatLng,
  moveTowards,
  realSpeed,
} from "@/lib/ship-motion";
import { useFleetStore } from "@/stores/fleetStore";
import { ShipConfig } from "@/types/ship";

const createShipIcon = (isSelected: boolean, isFaded: boolean) =>
  L.divIcon({
    className: "clear-background",
    html: `
      <div style="
        width: 16px; 
        height: 16px; 
        background-color: ${isSelected ? "#eab308" : "#f8fafc"}; /* Yellow if selected, white if not */
        border: 3px solid ${isSelected ? "#ca8a04" : "#64748b"}; 
        border-radius: 50%;
        box-shadow: 0 0 4px rgba(0,0,0,0.5);
        opacity: ${isFaded ? "0.3" : "1"};
      "></div>
    `,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });

/** Glides a marker to each position the server reports. */
function useGlide(ship: ShipConfig) {
  const map = useMap();
  const timeScale = useFleetStore((state) => state.timeScale);
  const markerRef = useRef<L.Marker>(null);
  const shown = useRef<LatLng>(ship.position);
  const lastKnots = useRef(0);
  const [lat, lng] = ship.position;

  useEffect(() => {
    // A ship reports speed 0 on the update in which it stops
    if (ship.speed > 0) lastKnots.current = ship.speed;

    const target: LatLng = [lat, lng];
    const speed = glideSpeed(
      distanceNm(shown.current, target),
      realSpeed(lastKnots.current, timeScale),
    );
    const show = (position: LatLng) => {
      shown.current = position;
      const marker = markerRef.current;
      const element = marker?.getElement();
      if (!marker || !element) return;
      marker.setLatLng(position);
      // setLatLng rounds to whole pixels, which makes slow ships stutter
      L.DomUtil.setPosition(
        element,
        map.project(position).subtract(map.getPixelOrigin()),
      );
    };
    // Browsers don't run animation frames in a hidden tab
    if (speed === null || document.hidden) {
      show(target);
      return;
    }

    let isZooming = false;
    const onZoomStart = () => (isZooming = true);
    const onZoomEnd = () => (isZooming = false);
    map.on("zoomstart", onZoomStart);
    map.on("zoomend", onZoomEnd);

    let previous = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const seconds = Math.max(0, now - previous) / 1000;
      // Leaflet moves markers itself during its zoom animation
      if (!isZooming) {
        previous = now;
        show(moveTowards(shown.current, target, speed * seconds));
      }
      if (shown.current !== target) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(frame);
      map.off("zoomstart", onZoomStart);
      map.off("zoomend", onZoomEnd);
    };
  }, [lat, lng, ship.speed, timeScale, map]);

  return markerRef;
}

export function ShipMarker({
  ship,
  isSelected,
  isFaded,
  onSelect,
}: {
  ship: ShipConfig;
  isSelected: boolean;
  isFaded: boolean;
  onSelect: (shipId: string) => void;
}) {
  const markerRef = useGlide(ship);
  // Fixed, so that React never moves the marker; useGlide does
  const [initialPosition] = useState(ship.position);
  const icon = useMemo(
    () => createShipIcon(isSelected, isFaded),
    [isSelected, isFaded],
  );

  return (
    <Marker
      ref={markerRef}
      position={initialPosition}
      icon={icon}
      eventHandlers={{
        click: () => {
          if (!isFaded) onSelect(ship.shipId);
        },
      }}
    >
      <Tooltip direction="top" offset={[0, -10]}>
        <div className="font-bold">{ship.name}</div>
        <div className="text-xs text-slate-500">{ship.speed} kn</div>
      </Tooltip>
    </Marker>
  );
}
