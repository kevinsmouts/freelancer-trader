import type { MapCard } from "./map-cards";
import type { RouteLeg } from "./route";
import { bySystemRuns, systemMapSvg, type Leg, type Pin, type SystemMapData } from "./system-map";
import { shortestPath, type TravelGraph } from "./travel";
import type { Base } from "./types";

/** One map per system a leg passes through, in the order you fly them. */
export function legMaps(
  leg: RouteLeg,
  data: { graph: TravelGraph; mapBySystem: Map<string, SystemMapData>; bases: Map<string, Base>; systemName: (id: string) => string; here: string },
): MapCard[] {
  const { graph, bases, systemName } = data;
  const path = shortestPath(graph, leg.from, leg.to);
  if (!path) return [];
  const dock = (id: string) => {
    const i = graph.dockPoint.get(id);
    return i === undefined ? undefined : graph.points[i];
  };

  const load: Leg["load"] = leg.cargo ? "loaded" : "empty";
  const perSystem = new Map<string, Leg[]>();
  for (const run of bySystemRuns(path.steps)) {
    const legs = perSystem.get(run.system);
    legs ? legs.push({ steps: run.steps, load }) : perSystem.set(run.system, [{ steps: run.steps, load }]);
  }

  const from = dock(leg.from);
  const to = dock(leg.to);
  const pins: Pin[] = [];
  const start = leg.cargo ? "Buy" : "Start";
  if (from) pins.push({ object: from, label: leg.from === data.here ? `You${leg.cargo ? " · Buy" : ""}` : start, role: leg.from === data.here ? "you" : "buy" });
  if (to) pins.push({ object: to, label: leg.cargo ? "Sell" : "Dock", role: leg.cargo ? "sell" : "buy" });

  const target = bases.get(leg.to);
  return [...perSystem].flatMap(([system, legs], i): MapCard[] => {
    const map = mapOf(system);
    if (!map) return [];
    const arrives = target?.system === system;
    return [{
      step: i + 1,
      name: systemName(system),
      goal: arrives ? `${leg.cargo ? "Sell" : "Dock"} at ${target.name}` : "Exit system",
      sells: arrives,
      draw: (size) => systemMapSvg(map, { legs, pins: pins.filter((p) => p.object.system === system), bases, systemName, size }),
    }];
  });

  function mapOf(system: string) {
    return data.mapBySystem.get(system);
  }
}
