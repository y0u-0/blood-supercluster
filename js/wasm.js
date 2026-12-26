import wasm from "../build/wasm.js";
import { Memory } from "./job.js";

/** Compiled for the first index and shared by the rest. */
let module;

/** One thread, in WebAssembly. Each index gets its own instance, so dropping the index frees everything. */
export class WasmKernel {
  /** Blocks to split a pass into. */
  blocks = 1;
  constructor() {
    module ??= new WebAssembly.Module(Uint8Array.from(atob(wasm), (char) => char.charCodeAt(0)));
    this.exports = new WebAssembly.Instance(module, {}).exports;
    this.exports.__wasm_call_ctors?.();
    this.memory = new Memory(this.exports.memory.buffer, 0n);
  }
  /** Space for `bytes`, filled with anything. Growing memory replaces its views, so don't hold on to them. */
  reserve(bytes) {
    const start = this.exports.blood_alloc(bytes, 16) >>> 0;
    if (start === 0) throw new RangeError(`Out of memory reserving ${bytes} bytes.`);
    if (this.memory.buffer !== this.exports.memory.buffer) this.memory.attach(this.exports.memory.buffer, 0n);
    return { memory: this.memory, start };
  }
  /** The address and size of a copy of `bytes` that the kernel can read. */
  share(bytes) {
    const { memory, start } = this.reserve(bytes.length);
    new Uint8Array(memory.buffer, start, bytes.length).set(bytes);
    return [BigInt(start), bytes.length];
  }
  run(job, pass, block = 0) {
    this.exports.sc_run(Number(job.address), pass, block);
  }
  /** Runs `src/build.blood` on a plan and the zooms it fills in, both as `Region.array` gives them. */
  build([plan], [zooms, bytes]) {
    this.exports.sc_build(Number(plan), Number(zooms), bytes / 12);
  }
  runAll(job, pass, blocks) {
    for (let block = 0; block < blocks; block++) this.run(job, pass, block);
  }
}
