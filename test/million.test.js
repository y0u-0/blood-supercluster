import { test } from "node:test";
import Supercluster from "supercluster";
import { Blood, sameZooms } from "./compare.js";
import { cities, even } from "./points.js";

for (const make of [even, cities]) {
  test(`a million points: ${make.name}`, () => {
    const points = make(1e6);
    sameZooms(new Blood({ maxZoom: 17 }).load(points), new Supercluster({ maxZoom: 17 }).load(points));
  });
}
