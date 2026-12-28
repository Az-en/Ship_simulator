import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Gauge, Compass, MoveRight } from "lucide-react";
import { STATUS_META } from "@/lib/ship-status";
import { ShipConfig, Status } from "@/types/ship";
import { useFleetStore } from "@/stores/fleetStore";
interface ShipCardProps {
  data: ShipConfig;
}

export default function ShipCard({ data }: ShipCardProps) {
  const selectedShipId = useFleetStore((state) => state.selectedShipId);
  const setSelectedShipId = useFleetStore((state) => state.setSelectedShipId);

  // Check if THIS specific card is the selected one
  const isSelected = selectedShipId === data.shipId;
  const { icon: StatusIcon, label, text } = STATUS_META[data.status];
  const isDistressed = data.status === Status.DISTRESSED;
  const fuelPercent = (data.fuel / data.fuelCapacity) * 100;

  return (
    <Card
      onClick={() => setSelectedShipId(data.shipId)}
      className={`cursor-pointer transition-all border shadow-sm hover:shadow-md active:scale-[0.99] 
        ${
          isSelected
            ? "bg-gray-800/90 border-blue-500 ring-1 ring-blue-500"
            : "bg-gray-900/70 border-transparent"
        }
      `}
    >
      <CardContent className="p-2 space-y-3">
        {/* Row 1: Name and Status */}
        <div className="flex justify-between items-start">
          <div className="text-lg font-semibold text-white tracking-tight">
            {data.name}
          </div>
          <div
            className={`flex items-center gap-1.5 text-xs font-medium tracking-wider ${text}`}
          >
            <StatusIcon
              className={`w-3 h-3 ${isDistressed ? "animate-bounce" : ""}`}
            />
            <span className="text-sm font-bold uppercase tracking-wide">
              {label}
            </span>
          </div>
        </div>

        {/* Row 2: Stats */}
        <div className="flex justify-between items-center text-sm text-slate-400 font-medium">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1">
              <Gauge className="w-4 h-4 text-slate-500" />
              {data.speed} kn
            </span>
            <span className="flex items-center gap-1">
              <Compass className="w-4 h-4 text-slate-500" />
              {data.heading}°
            </span>
          </div>
          <div className="flex items-center gap-1 text-slate-400">
            <MoveRight className="w-4 h-4 text-slate-500" />
            <span className="font-semibold text-slate-300">
              {data.destination}
            </span>
          </div>
        </div>

        {/* Row 3: Fuel/Progress */}
        <div className="space-y-1 pt-1">
          <Progress
            value={fuelPercent}
            className={`h-1 bg-slate-100/10 [&>div]:bg-white`}
          />
          <div className="text-right text-xs font-semibold text-slate-500">
            {Math.round(data.fuel).toLocaleString("en")} t fuel
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
