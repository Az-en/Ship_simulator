"use client";

import { useCallback, useEffect, useState } from "react";
import * as L from "leaflet";
import { FeatureGroup, Polygon, Tooltip, useMap } from "react-leaflet";
import { EditControl } from "react-leaflet-draw";
import { toast } from "sonner";
import { sendToServer, useFleetStore } from "@/stores/fleetStore";
import { Role, useRoleStore } from "@/stores/role";

const ZONE_STYLE: L.PathOptions = {
  color: "#97009c",
  fillColor: "#97009c",
  fillOpacity: 0.2,
  weight: 3,
};

const DRAW_OPTIONS = {
  rectangle: false,
  circle: false,
  circlemarker: false,
  marker: false,
  polyline: false,
  polygon: {
    allowIntersection: false,
    drawError: {
      color: "#e1e100",
      message: "<strong>Error:</strong> shape edges cannot cross!",
    },
    shapeOptions: { color: "#97009c" },
  },
};

/** The zone id is passed to Leaflet as an extra layer option. */
const zoneIdOf = (layer: L.Layer) =>
  (layer.options as { zoneId?: string }).zoneId;

/** Draw, edit and delete tools. Reports refused changes through onRefused. */
function ZoneEditor({
  group,
  onRefused,
}: {
  group: L.FeatureGroup;
  onRefused: () => void;
}) {
  const map = useMap();

  // EditControl rebuilds its toolbar whenever this function changes
  const handleCreated = useCallback(
    async ({ layer }: L.DrawEvents.Created) => {
      group.removeLayer(layer);
      const ack = await sendToServer<{ zoneName: string }>(
        "NewRestrictidArea",
        { coordinates: (layer as L.Polygon).getLatLngs() },
      );
      if (ack) toast.success(`${ack.zoneName} added`);
    },
    [group],
  );

  // Not passed to EditControl, which never removes its edit/delete listeners
  useEffect(() => {
    const sendAll = async (event: string, messages: object[]) => {
      const acks = await Promise.all(
        messages.map((message) => sendToServer(event, message)),
      );
      if (acks.includes(null)) onRefused();
    };
    const handleEdited = (e: L.LeafletEvent) =>
      void sendAll(
        "UpdateRestrictedArea",
        (e as L.DrawEvents.Edited).layers.getLayers().map((layer) => ({
          id: zoneIdOf(layer),
          coordinates: (layer as L.Polygon).getLatLngs(),
        })),
      );
    const handleDeleted = (e: L.LeafletEvent) =>
      void sendAll(
        "DeleteRestrictedArea",
        (e as L.DrawEvents.Deleted).layers
          .getLayers()
          .map((layer) => ({ id: zoneIdOf(layer) })),
      );

    map.on("draw:edited", handleEdited);
    map.on("draw:deleted", handleDeleted);
    return () => {
      map.off("draw:edited", handleEdited);
      map.off("draw:deleted", handleDeleted);
    };
  }, [map, onRefused]);

  return (
    <EditControl
      position="topright"
      draw={DRAW_OPTIONS}
      onCreated={handleCreated}
    />
  );
}

/**
 * Restricted zones as held by the server. Command can draw, edit and delete
 * them; everyone's map updates when the server broadcasts the new zones.
 */
export default function ZoneLayer() {
  const zones = useFleetStore((state) => state.restrictedZones);
  const isCommand = useRoleStore((state) => state.role === Role.COMMAND);
  const [group, setGroup] = useState<L.FeatureGroup | null>(null);

  // Remounting the polygons undoes local edits that the server refused
  const [revision, setRevision] = useState(0);
  const undoLocalEdits = useCallback(() => setRevision((r) => r + 1), []);

  const polygons = zones.map((zone) => (
    <Polygon
      key={`${zone.id}-${revision}`}
      positions={zone.coordinates}
      pathOptions={ZONE_STYLE}
      {...{ zoneId: zone.id }}
    >
      <Tooltip sticky>{zone.name}</Tooltip>
    </Polygon>
  ));

  if (!isCommand) return <>{polygons}</>;

  return (
    <FeatureGroup ref={setGroup}>
      {group && <ZoneEditor group={group} onRefused={undoLocalEdits} />}
      {polygons}
    </FeatureGroup>
  );
}
