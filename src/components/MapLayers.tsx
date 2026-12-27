import { mapLayers, type LocalLayers } from "../app/localMap";

export function MapLayers({
  layers,
  change,
  owns,
  projects = false,
}: {
  layers: LocalLayers;
  change: (l: LocalLayers) => void;
  owns: boolean;
  projects?: boolean;
}) {
  return (
    <div className="local-toggles">
      {(Object.keys(mapLayers) as (keyof LocalLayers)[])
        .filter(
          (key) => (key !== "control" || owns) && (key !== "work" || projects),
        )
        .map((key) => (
          <label key={key}>
            <input
              type="checkbox"
              name={key}
              checked={!!layers[key]}
              onChange={() => change({ ...layers, [key]: !layers[key] })}
            />
            {mapLayers[key]}
          </label>
        ))}
    </div>
  );
}
