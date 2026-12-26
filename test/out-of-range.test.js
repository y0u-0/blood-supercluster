import { testEveryOption } from "./every-option.js";
import { cities, point, pointsAt, randomFrom } from "./points.js";

const random = randomFrom(7);

testEveryOption(
  "points beyond the map",
  pointsAt(50000, () => [-200 + 400 * random(), -90 + 180 * random()]),
);
testEveryOption(
  "points far beyond the map",
  pointsAt(3000, () => [-2000 + 4000 * random(), -100 + 200 * random()]),
);
testEveryOption("one point far beyond the map", [...cities(30000), point(30000, 5000, 0)]);
