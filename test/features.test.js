import { testEveryOption } from "./every-option.js";
import { cities, even, pointsAt } from "./points.js";

testEveryOption(
  "some ids",
  even(50000).map((feature, i) => (i % 3 ? feature : { ...feature, id: `feature-${i}` })),
);
testEveryOption(
  "MultiPoints and missing geometry",
  cities(30000).map((feature, i) => {
    if (i % 11) return feature;
    const coordinates = [
      [i / 1e3, 10],
      [i / 1e3, 10.001],
    ];
    return { ...feature, geometry: i % 2 ? null : { type: "MultiPoint", coordinates } };
  }),
);
testEveryOption("no points", []);
testEveryOption(
  "one point",
  pointsAt(1, () => [1, 2]),
);
testEveryOption(
  "two points",
  pointsAt(2, () => [1, 2]),
);
testEveryOption(
  "three points",
  pointsAt(3, (i) => [i, 2]),
);
