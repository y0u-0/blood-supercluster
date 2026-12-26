import { testEveryOption } from "./every-option.js";
import { pointsAt } from "./points.js";

testEveryOption(
  "a sorted line",
  pointsAt(100000, (i) => [-170 + i * 0.0034, 10]),
);
