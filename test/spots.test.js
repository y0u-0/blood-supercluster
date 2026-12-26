import { testEveryOption } from "./every-option.js";
import { pointsAt } from "./points.js";

testEveryOption(
  "one spot",
  pointsAt(100000, () => [12.5, 41.9]),
);
testEveryOption(
  "a few spots",
  pointsAt(100000, (i) => [12.5 + (i % 7) * 1e-4, 41.9 + (i % 3) * 1e-4]),
);
// One radius apart at zoom 17: the first spot takes the second, which then can't take the third.
testEveryOption(
  "a chain of spots",
  pointsAt(100000, (i) => [(i % 3) * 0.00021, 0]),
);
testEveryOption(
  "a crowded sorted line",
  pointsAt(100000, (i) => [10 + i * 1e-6, 10 + (i % 10) * 1e-6]),
);
testEveryOption(
  "a lattice",
  pointsAt(90000, (i) => [(i % 300) * 0.703125 - 100, Math.floor(i / 300) * 0.5 - 75]),
);
