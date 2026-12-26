import assert from "node:assert/strict";
import { test } from "node:test";
import Supercluster from "supercluster";
import { Blood, sameQueries, sameZooms } from "./compare.js";
import { cities } from "./points.js";

const points = cities(30000).map((feature, i) => ({ ...feature, id: i * 2 }));
const lngs = points.map((feature) => feature.geometry.coordinates[0]);
const lats = points.map((feature) => feature.geometry.coordinates[1]);
const bytes = new TextEncoder().encode(JSON.stringify(points));
const sum = {
  map: ({ index }) => ({ sum: index }),
  reduce: (total, { sum }) => {
    total.sum += sum;
  },
};

test("loadArrays gives the same index as load", () => {
  const properties = points.map((feature) => feature.properties);
  const ids = points.map((feature) => feature.id);
  const actual = new Blood().loadArrays(lngs, lats, { properties, ids });
  const expected = new Supercluster().load(points);
  sameQueries(actual, expected);
  sameZooms(actual, expected);
});

test("loadArrays works without properties and ids", () => {
  const actual = new Blood().loadArrays(Float64Array.from(lngs), Float64Array.from(lats));
  const expected = new Supercluster().load(points.map(({ type, geometry }) => ({ type, geometry, properties: null })));
  sameQueries(actual, expected);
});

test("loadArrays refuses lists of different lengths", () => {
  assert.throws(() => new Blood().loadArrays([1, 2], [1]), RangeError);
});

test("reduce runs in JavaScript, except for loadArrays", () => {
  const expected = new Supercluster(sum).load(points);
  sameQueries(new Blood(sum).load(points), expected);
  sameQueries(new Blood(sum).loadBytes(bytes), expected);
  assert.throws(() => new Blood(sum).loadArrays(lngs, lats), TypeError);
});

test("an index can be loaded again", () => {
  const index = new Blood().loadBytes(bytes);
  index.getClusters([-180, -85, 180, 85], 3);
  sameQueries(index.load(points.slice(0, 5000)), new Supercluster().load(points.slice(0, 5000)));
  sameQueries(index.loadBytes(bytes), new Supercluster().load(points));
  sameQueries(new Blood(sum).load(points).load(points), new Supercluster(sum).load(points));
});
