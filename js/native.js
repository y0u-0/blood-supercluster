import { existsSync } from "node:fs";
import { dlopen, getRawPointer, suffix } from "node:ffi";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { setFlagsFromString } from "node:v8";
import BloodSupercluster from "./index.js";
import { Memory } from "./job.js";

// Node 26 crashes if it exits while V8 is still compiling a fast call to a native function, which a
// short script can run into after its work is done. Ordinary calls don't have the problem, and a
// load only makes a few.
setFlagsFromString("--no-turbo-fast-api-calls");

const library = fileURLToPath(new URL(`../build/libsupercluster.${suffix}`, import.meta.url));
if (!existsSync(library)) {
  throw new Error(
    `${library} is missing. Build it first: https://github.com/y0u-0/blood-supercluster#use-all-cpu-cores`,
  );
}

const signature = { arguments: ["pointer", "u32", "u32"], return: "void" };
const { functions } = dlopen(library, {
  sc_run: signature,
  sc_run_parallel: signature,
  sc_build_parallel: { arguments: ["pointer", "pointer", "u64"], return: "void" },
  blood_cdylib_last_trap: { arguments: [], return: "u32" },
});

// Node unloads the library when it exits, which crashes Blood's idle threads because they still run code in it.
// Opening it once more, outside of what Node keeps track of, means it stays loaded.
const RTLD_NOW = 2;
const system = dlopen(null, { dlopen: { arguments: ["string", "i32"], return: "pointer" } });
system.functions.dlopen(library, RTLD_NOW);

/** All cores, in native code. */
export class NativeKernel {
  /** Two blocks per core, so that one slow core does not hold up a whole pass. */
  blocks = 2 * availableParallelism();
  reserve(bytes) {
    const buffer = new ArrayBuffer(bytes);
    return { memory: new Memory(buffer, getRawPointer(buffer)), start: 0 };
  }
  /** The address and size of `bytes`, which stay where they are. */
  share(bytes) {
    return [getRawPointer(bytes.buffer) + BigInt(bytes.byteOffset), bytes.length];
  }
  run(job, pass, block = 0) {
    functions.sc_run(job.address, pass, block);
    this.check();
  }
  /** Runs `src/build.blood` on a plan and the zooms it fills in, both as `Region.array` gives them. */
  build([plan], [zooms, bytes]) {
    functions.sc_build_parallel(plan, zooms, BigInt(bytes / 12));
    this.check();
  }
  runAll(job, pass, blocks) {
    functions.sc_run_parallel(job.address, pass, blocks);
    this.check();
  }
  /** Native library entries return after a trap, so ask. */
  check() {
    const trap = functions.blood_cdylib_last_trap();
    if (trap !== 0) throw new Error(`The native kernel stopped with trap ${trap}.`);
  }
}

/** Supercluster on all cores. Needs `node --experimental-ffi`. */
export default class NativeSupercluster extends BloodSupercluster {
  static Kernel = NativeKernel;
}
