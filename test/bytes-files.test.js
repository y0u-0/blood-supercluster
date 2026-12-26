import assert from "node:assert/strict";
import { test } from "node:test";
import Supercluster from "supercluster";
import { Blood, sameQueries, sameZooms } from "./compare.js";
import { chooser, collection, decoy, encode, messyFeatures } from "./geojson.js";
import { cities, even, randomFrom } from "./points.js";

const choose = chooser(randomFrom(11));
const repeat = (count, value) => Array.from({ length: count }, () => value);

/** Files that Blood reads itself. */
const files = {
  "a FeatureCollection": () => JSON.stringify(collection(even(50000))),
  "an array of features": () => JSON.stringify(cities(50000)),
  "messy features": () =>
    JSON.stringify(collection(messyFeatures(40000, choose), { name: "},{", crs: { list: [1, "]"] } })),
  "indented text": () => JSON.stringify(collection(messyFeatures(20000, choose)), null, 2),
  "tabs and Windows line ends": () =>
    `${JSON.stringify(collection(messyFeatures(20000, choose)), null, "\t").replaceAll("\n", "\r\n")}\r\n `,
  "members after the features": () =>
    `{"features":${JSON.stringify(messyFeatures(10000, choose))},"type":"FeatureCollection","after":{"features":[1,2]}}`,
  "one feature larger than a block": () =>
    JSON.stringify(
      collection(messyFeatures(20000, choose).with(300, { ...decoy, properties: { list: repeat(40000, decoy) } })),
    ),
  "blocks with few features or none": () =>
    JSON.stringify(
      collection(
        cities(70).map((point, i) => ({ ...point, properties: { i, pad: "x".repeat(i % 5 ? 9000 : 60000) } })),
      ),
    ),
  "mostly decoys": () =>
    JSON.stringify(collection(repeat(200, { ...decoy, properties: { list: repeat(200, decoy) } }))),
  "no features": () => '{"type":"FeatureCollection","features":[ ]}',
  "one feature": () => JSON.stringify(collection([decoy])),
  "repeated members": () =>
    '[{"type":"Feature","geometry":{"type":"Point","coordinates":[1,2]},"geometry":{"type":"Point","coordinates":[3,4]},"properties":1,"properties":{"last":true}}]',
};

/** Files that Blood leaves to `JSON.parse`. */
const unusualFiles = {
  "a MultiPoint": () =>
    JSON.stringify(
      collection([
        ...even(9000),
        {
          ...decoy,
          geometry: {
            type: "MultiPoint",
            coordinates: [
              [1, 2],
              [3, 4],
            ],
          },
        },
      ]),
    ),
  "a feature without geometry": () => JSON.stringify(collection([{ ...decoy, geometry: null }, ...even(9000)])),
  "an unknown geometry": () =>
    JSON.stringify(collection([...even(9000), { ...decoy, geometry: { type: "Pin", coordinates: [1, 2] } }])),
  "an escaped key": () => JSON.stringify(collection(even(9000))).replace('"geometry"', '"geom\\u0065try"'),
  "two lists of features": () =>
    `{"features":${JSON.stringify(even(3000))},"features":${JSON.stringify(cities(3000))}}`,
};

function testFiles(made, { readInBlood }) {
  for (const [name, make] of Object.entries(made)) {
    test(name, () => {
      const text = make();
      const parsed = JSON.parse(text);
      const options = { maxZoom: 14 };
      const expected = new Supercluster(options).load(Array.isArray(parsed) ? parsed : parsed.features);
      const actual = new Blood(options).loadBytes(encode(text));
      assert.equal(Boolean(actual._text), readInBlood);
      sameQueries(actual, expected);
      sameZooms(actual, expected);
    });
  }
}

testFiles(files, { readInBlood: true });
testFiles(unusualFiles, { readInBlood: false });
