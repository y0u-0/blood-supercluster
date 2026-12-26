import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { promisify } from "node:util";

const program = `
  import Native from "${new URL("../js/native.js", import.meta.url)}";
  import { cities } from "${new URL("points.js", import.meta.url)}";
  new Native().load(cities(50000));
`;

test("a program that exits right after loading does not crash", { skip: !process.env.NATIVE }, async () => {
  // Before this was fixed, about one run in five crashed on Linux.
  for (let round = 0; round < 10; round++) {
    const runs = Array.from({ length: 4 }, () =>
      promisify(execFile)(process.execPath, ["--experimental-ffi", "--input-type=module", "--eval", program]),
    );
    for (const run of await Promise.allSettled(runs)) assert.equal(run.reason, undefined);
  }
});
