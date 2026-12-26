import assert from "node:assert/strict";

/** The class under test: WebAssembly, or the native build if `NATIVE` is set. */
export const { default: Blood } = await import(process.env.NATIVE ? "../js/native.js" : "../js/index.js");

const BOXES = [
  [-180, -85, 180, 85],
  [170, -40, -170, 40],
  [-10, 35, 30, 60],
  [-180, -90, 180, 90],
];
const TILES = [
  [0, 0, 0],
  [1, 0, 0],
  [2, 3, 1],
  [5, 0, 12],
  [5, 31, 12],
  [6, 33, 22],
  [9, 300, 180],
];

/** Asserts that both indexes answer every kind of query the same, in the same order. */
export function sameQueries(actual, expected) {
  for (const zoom of [0, 1, 2, 4, 7, 11, 15, expected.options.maxZoom + 1]) {
    for (const box of BOXES) {
      const clusters = expected.getClusters(box, zoom);
      assert.deepEqual(actual.getClusters(box, zoom), clusters, `getClusters at zoom ${zoom}`);
      for (const { id } of clusters.filter((feature) => feature.properties?.cluster).slice(0, 20)) {
        assert.deepEqual(actual.getChildren(id), expected.getChildren(id), `getChildren of ${id}`);
        assert.deepEqual(actual.getLeaves(id, 25, 3), expected.getLeaves(id, 25, 3), `getLeaves of ${id}`);
        assert.equal(
          actual.getClusterExpansionZoom(id),
          expected.getClusterExpansionZoom(id),
          `expansion zoom of ${id}`,
        );
      }
    }
  }
  for (const tile of TILES) assert.deepEqual(actual.getTile(...tile), expected.getTile(...tile), `getTile ${tile}`);
}

const ROW = 6;
/** The numbers of a row that queries read. The third is only used while supercluster builds its index. */
const FIELDS = [0, 1, 3, 4, 5];

/** Asserts that every zoom has the same rows, and a KD-tree in the same order. */
export function sameZooms(actual, expected) {
  const { minZoom, maxZoom } = expected.options;
  for (let zoom = maxZoom + 1; zoom >= minZoom; zoom--) {
    const want = expected.trees[zoom];
    const got = actual.trees[zoom];
    assert.equal(got.numItems, want.numItems, `items at zoom ${zoom}`);
    if (zoom <= maxZoom && want === expected.trees[zoom + 1]) continue;
    const { data } = got;
    got.sortAll();
    const { ids } = got;
    // Millions of rows, so `assert` only runs on a difference.
    for (let i = 0; i < want.numItems; i++) {
      if (want.ids[i] !== ids[i]) assert.fail(`The trees at zoom ${zoom} differ at ${i}.`);
      for (const field of FIELDS) {
        const at = i * ROW + field;
        if (want.data[at] !== data[at]) {
          assert.fail(`Zoom ${zoom}, row ${i}, field ${field} is ${data[at]} instead of ${want.data[at]}.`);
        }
      }
    }
  }
}
