import { cities } from "./points.js";

/** Random helpers that share one generator. */
export function chooser(random) {
  const below = (limit) => Math.floor(random() * limit);
  return {
    below,
    chance: (share) => random() < share,
    pick: (list) => list[below(list.length)],
    digits: (count) => Array.from({ length: count }, () => below(10)).join(""),
  };
}

export const encode = (text) => new TextEncoder().encode(text);

export const collection = (features, members = {}) => ({ type: "FeatureCollection", ...members, features });

/** A feature that is hidden in other features' properties, where it must not count. */
export const decoy = { type: "Feature", properties: { decoy: true }, geometry: { type: "Point", coordinates: [1, 2] } };

const strings = [
  '},{"type":"Feature","properties":{},"geometry":{"type":"Point","coordinates":[1,2]}},{',
  "\\",
  '\\"',
  '"'.repeat(17),
  "\\".repeat(33),
  "]}}]}",
  "a\nb\tc",
  "مرحبا 🌍 \u2028",
  "x".repeat(200),
  "",
];

/** Valid point features with members in any order, extra members, and strings that look like GeoJSON. */
export function messyFeatures(count, { below, chance, pick }) {
  return cities(count).map(({ geometry: { coordinates } }, index) => {
    const members = [
      ["type", "Feature"],
      [
        "properties",
        pick([
          null,
          {},
          {
            index,
            text: pick(strings),
            [pick(strings) || "key"]: [pick(strings), { deep: [[], {}, [pick(strings)]] }],
          },
          { nested: [decoy, decoy, { list: [decoy] }], index },
          { number: -1.5e-7, yes: true, no: false },
        ]),
      ],
      [
        "geometry",
        chance(0.5)
          ? { type: "Point", coordinates }
          : { bbox: [1, 2, 3, 4], coordinates: [...coordinates, 12.5], type: "Point", note: pick(strings) },
      ],
    ];
    if (chance(0.3)) members.push(["id", pick([index, `id ${index}`, pick(strings)])]);
    if (chance(0.2)) {
      members.push(["bbox", [0, 0, 1, 1]]);
      members.push([pick(["extra", "geometry2", "Type", "مرحبا"]), { related: decoy, text: pick(strings) }]);
    }
    for (let last = members.length - 1; last > 0; last--) {
      const other = below(last + 1);
      [members[last], members[other]] = [members[other], members[last]];
    }
    return Object.fromEntries(members);
  });
}
