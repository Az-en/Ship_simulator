"use client";

import React, { useEffect } from "react";
import {
  MapContainer,
  TileLayer,
  useMap,
  Polygon,
  CircleMarker,
  Tooltip,
  Polyline,
} from "react-leaflet";
import { useCoordinatesStore } from "@/stores/coordinatesStore";
import { useFleetStore } from "@/stores/fleetStore";
import { useRoleStore } from "@/stores/role";
import { ShipMarker } from "@/components/ship-marker";
import { WaypointPicker } from "@/components/waypoint-picker";
import ZoneLayer from "@/components/zone-layer";

import "leaflet/dist/leaflet.css";
import "leaflet-draw/dist/leaflet.draw.css";

function MapFix() {
  const map = useMap();

  useEffect(() => {
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 100);
    return () => clearTimeout(timer);
  }, [map]);

  return null;
}

export default function MapCanvas() {
  // Navigation Environment State
  // const bb = useCoordinatesStore((state) => state.bb);
  const nWater = useCoordinatesStore((state) => state.navigableWater);
  const ports = useCoordinatesStore((state) => state.ports);

  // Role State
  const role = useRoleStore((state) => state.role);
  const captainShipId = useRoleStore((state) => state.captainShipId);

  // Fleet State
  const ships = useFleetStore((state) => state.fleetUpdates);
  const selectedShipId = useFleetStore((state) => state.selectedShipId);
  const setSelectedShipId = useFleetStore((state) => state.setSelectedShipId);

  // Synchronize selection for captain's vessel
  useEffect(() => {
    if (
      role === "CAPTAIN" &&
      captainShipId &&
      selectedShipId !== captainShipId
    ) {
      setSelectedShipId(captainShipId);
    }
  }, [role, captainShipId, selectedShipId, setSelectedShipId]);

  return (
    <div className="h-full w-full">
      <MapContainer
        center={[25.5, 54.5]}
        zoom={6}
        scrollWheelZoom={true}
        className="h-full w-full z-0"
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          maxZoom={19}
        />
        <MapFix />


        {/* --- Map Environment Data (Water & Ports) --- */}
        {nWater && nWater.length > 0 && (
          <>
            <Polygon
              positions={nWater}
              pathOptions={{
                color: "#3b82f6",
                fillColor: "#3b82f6",
                fillOpacity: 0.2,
                weight: 1,
              }}
            />
            {/* {nWater.map((point, index) => (
              <CircleMarker
                key={`water-pt-${index}`}
                center={point as [number, number]}
                radius={3}
                pathOptions={{
                  color: "#60a5fa",
                  fillColor: "#60a5fa",
                  fillOpacity: 1,
                  weight: 1,
                }}
              >
                <Tooltip direction="top" offset={[0, -5]} opacity={0.8}>
                  <span className="text-xs font-mono text-gray-800">
                    {point[0]}, {point[1]}
                  </span>
                </Tooltip>
              </CircleMarker>
            ))} */}
          </>
        )}

        {ports?.map((port) => (
          <CircleMarker
            key={port.id}
            center={port.position}
            radius={6}
            pathOptions={{
              color: "#10b981",
              fillColor: "#10b981",
              fillOpacity: 1,
              weight: 2,
            }}
          >
            <Tooltip direction="top" offset={[0, -10]} opacity={1}>
              <span className="font-bold">{port.name}</span>
            </Tooltip>
          </CircleMarker>
        ))}

        {/* --- Fleet Rendering --- */}
        {ships.map((ship) => {
          const isSelected = ship.shipId === selectedShipId;
          const isFaded = role === "CAPTAIN" && ship.shipId !== captainShipId;

          return (
            <React.Fragment key={ship.shipId}>
              {/* 1. The Ship Marker */}
              <ShipMarker
                ship={ship}
                isSelected={isSelected}
                isFaded={isFaded}
                onSelect={setSelectedShipId}
              />

              {/* 2. The Animated Path (Only shown if this ship is selected AND has a path) */}
              {isSelected && ship.path && ship.path.length > 0 && (
                <Polyline
                  positions={ship.path}
                  pathOptions={{
                    color: "#06b6d4", // Cyan color for the path
                    weight: 3,
                    className: "animated-ship-path", // Triggers the CSS animation
                  }}
                />
              )}

              {/* 3. The waypoint it has been diverted to */}
              {isSelected && ship.waypoint && (
                <CircleMarker
                  center={ship.waypoint}
                  radius={7}
                  pathOptions={{
                    color: "#0e7490",
                    fillColor: "#06b6d4",
                    fillOpacity: 0.9,
                    weight: 3,
                  }}
                >
                  <Tooltip direction="top" offset={[0, -10]}>
                    {ship.name} waypoint
                  </Tooltip>
                </CircleMarker>
              )}
            </React.Fragment>
          );
        })}

        <ZoneLayer />
        {role === "COMMAND" && <WaypointPicker />}
      </MapContainer>
    </div>
  );
}
