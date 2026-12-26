import { test } from "node:test";
import Supercluster from "supercluster";
import { Blood, sameQueries, sameZooms } from "./compare.js";

const options = [
  {},
  { maxZoom: 17 },
  { maxZoom: 3 },
  { maxZoom: 0 },
  { maxZoom: 30, minZoom: 2 },
  { radius: 400, maxZoom: 14 },
  { radius: 64, maxZoom: 16 },
  { radius: 0.001, maxZoom: 16 },
  { radius: 0 },
  { radius: 700, maxZoom: 5 },
  { minPoints: 1 },
  { minPoints: 3, maxZoom: 14 },
  { minPoints: 5 },
  { maxZoom: 20, radius: 81.5, minZoom: 3, nodeSize: 7 },
  { maxZoom: 12, radius: 64, extent: 8192 },
  { maxZoom: 12, radius: 256 },
  { nodeSize: 2 },
  { nodeSize: 16, generateId: true },
];

/** Compares the index of `points` with supercluster's, for every set of options. */
export function testEveryOption(name, points) {
  test(name, async (t) => {
    for (const option of options) {
      await t.test(JSON.stringify(option), () => {
        const expected = new Supercluster(option).load(points);
        const actual = new Blood(option).load(points);
        // Queries go first, so that they see trees that are only sorted where they look.
        if (points.length <= 50000) sameQueries(actual, expected);
        sameZooms(actual, expected);
      });
    }
  });
}
