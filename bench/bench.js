// Times how long a million points take to load:
//   npm run bench -- [even|cities] [file|memory] [load|zooms]
// "file" starts from the bytes of a GeoJSON file. "memory" starts from parsed features or typed arrays.
// "zooms" also prepares every zoom, which otherwise happens on the first query there.
import { loadavg } from "node:os";
import Supercluster from "supercluster";
import Blood from "../js/index.js";
import Native from "../js/native.js";
import * as sets from "../test/points.js";

const COUNT = 1e6;
const JS_RUNS = 3;
const BLOOD_RUNS = 15;
const options = { maxZoom: 17 };

const [name = "cities", source = "file", work = "load"] = process.argv.slice(2);

/** Ways to load, by name. The first is what the others are compared with. */
const sources = {
  file() {
    const bytes = Buffer.from(JSON.stringify({ type: "FeatureCollection", features: sets[name](COUNT) }));
    return {
      supercluster: () => new Supercluster(options).load(JSON.parse(bytes).features),
      "WebAssembly, loadBytes": () => new Blood(options).loadBytes(bytes),
      "native, loadBytes": () => new Native(options).loadBytes(bytes),
    };
  },
  memory() {
    const features = sets[name](COUNT);
    const lngs = Float64Array.from(features, (feature) => feature.geometry.coordinates[0]);
    const lats = Float64Array.from(features, (feature) => feature.geometry.coordinates[1]);
    const properties = features.map((feature) => feature.properties);
    return {
      supercluster: () => new Supercluster(options).load(features),
      "WebAssembly, load": () => new Blood(options).load(features),
      "native, load": () => new Native(options).load(features),
      "WebAssembly, loadArrays": () => new Blood(options).loadArrays(lngs, lats, { properties }),
      "native, loadArrays": () => new Native(options).loadArrays(lngs, lats, { properties }),
    };
  },
};

function measure(load) {
  globalThis.gc?.();
  const start = performance.now();
  const index = load();
  if (work === "zooms") for (const tree of new Set(index.trees)) tree?.sortAll?.();
  return performance.now() - start;
}

const [[baseline, loadBaseline], ...others] = Object.entries(sources[source]());
const times = { [baseline]: [] };
for (const [way, load] of others) {
  times[way] = [];
  measure(load);
}
for (let run = 0; run < BLOOD_RUNS; run++) {
  if (run < JS_RUNS) times[baseline].push(measure(loadBaseline));
  for (const [way, load] of others) times[way].push(measure(load));
}

const median = (list) => list.toSorted((a, b) => a - b)[list.length >> 1];
const show = (ms) => ms.toFixed(ms < 100 ? 1 : 0);
console.log(`${COUNT} points (${name}) from ${source}, ${work}, load average ${loadavg()[0].toFixed(1)}`);
for (const [way, list] of Object.entries(times)) {
  const middle = show(median(list)).padStart(6);
  const factor = (median(times[baseline]) / median(list)).toFixed(1).padStart(5);
  const range = `${show(Math.min(...list))}-${show(Math.max(...list))}`;
  console.log(`  ${way.padEnd(24)}${middle} ms  ${factor}x  (${range}, ${list.length} runs)`);
}
