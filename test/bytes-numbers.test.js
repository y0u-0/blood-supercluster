import assert from "node:assert/strict";
import { test } from "node:test";
import { TextPoints } from "../js/text.js";
import { Blood } from "./compare.js";
import { chooser, encode } from "./geojson.js";
import { randomFrom } from "./points.js";

const random = randomFrom(11);
const { below, digits, pick } = chooser(random);

/** The decimal digits of a number exactly between two floats, or next to it. */
function nearTie() {
  const float = 1 + below(127) + below(2 ** 30) / 2 ** 30;
  const halfGap = 2 ** (Math.floor(Math.log2(float)) - 53);
  const scaled = (BigInt(Math.round(float * 2 ** 46)) * 10n ** 19n) / 2n ** 46n;
  const number = scaled + BigInt(Math.round(halfGap * 1e19)) + BigInt(below(3) - 1);
  return number
    .toString()
    .replace(/(\d{19})$/, ".$1")
    .replace(/0+$/, "")
    .slice(0, 21);
}

const kinds = [
  () => String((random() - 0.5) * 360),
  () => String(random() * 10 ** -below(12)),
  () => `${below(180)}.${digits(1 + below(22))}`,
  () => `-${1 + below(9)}${digits(below(18))}`,
  () => `${below(90)}.5${"0".repeat(below(16))}${pick(["", "1"])}`,
  nearTie,
  () => pick(["0", "-0", "0.0", "1e2", "-1.5E-3", "180", "1E+1", "0.30000000000000004"]),
  () => pick(["9007199254740993.0", "9007199254740992.5", "1152921504606846977", "9999999999999999999"]),
];

test("coordinates are the same floats that JSON.parse reads", () => {
  const count = 200000;
  for (let round = 0; round < kinds.length; round++) {
    const pairs = Array.from({ length: count }, (_, i) => [
      kinds[(i + round) % kinds.length](),
      kinds[(i * 3 + round) % kinds.length](),
    ]);
    const features = pairs.map((pair) => `{"geometry":{"type":"Point","coordinates":[${pair}]}}`);
    const points = TextPoints.read(new Blood.Kernel(), encode(`[${features}]`));
    pairs.forEach((pair, i) => {
      const read = points.position(i);
      if (!pair.every((number, axis) => Object.is(read[axis], JSON.parse(number)))) {
        assert.fail(`[${pair}] was read as [${read}]`);
      }
    });
  }
});
