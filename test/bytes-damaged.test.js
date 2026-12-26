import assert from "node:assert/strict";
import { test } from "node:test";
import Supercluster from "supercluster";
import { Blood } from "./compare.js";
import { chooser, collection, encode, messyFeatures } from "./geojson.js";
import { cities, randomFrom } from "./points.js";

const WORLD = [-180, -90, 180, 90];
const choose = chooser(randomFrom(11));
const { below, chance, pick } = choose;
const likelyBytes = [...encode('{}[],:"\\0123456789.-+eE ntfua\n')];

/** A small valid file with one or two bytes replaced, and sometimes the end cut off. */
function damagedFile(plain) {
  const features = plain ? cities(2 + below(6)) : messyFeatures(1 + below(5), choose);
  const ordered = features.map(({ type, id, properties, geometry: { coordinates } }) => ({
    type,
    id,
    properties,
    geometry: { type: "Point", coordinates },
  }));
  const bytes = encode(JSON.stringify(collection(ordered)));
  for (let hits = 1 + below(2); hits > 0; hits--) bytes[below(bytes.length)] = pick([...likelyBytes, below(256)]);
  return chance(0.2) ? bytes.subarray(0, below(bytes.length)) : bytes;
}

const resultOf = (load) => {
  try {
    return load().getClusters(WORLD, 17);
  } catch {
    return null;
  }
};

test("a damaged file loads the same whenever JSON.parse accepts it", () => {
  let accepted = 0;
  for (let n = 0; n < 6000; n++) {
    const bytes = damagedFile(n % 2 === 1);
    const text = new TextDecoder().decode(bytes);
    const expected = resultOf(() => new Supercluster().load(JSON.parse(text).features));
    const actual = resultOf(() => new Blood().loadBytes(bytes));
    // Blood reads properties and ids when a query returns them, so it may accept a file with a mistake there.
    if (!expected) continue;
    accepted++;
    assert.deepEqual(actual, expected, text);
  }
  assert.ok(accepted > 1000, `Only ${accepted} files were still valid.`);
});
