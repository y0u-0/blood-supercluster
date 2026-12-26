/** The job record of `src/job.blood`: settings, then the address and length of each array. */
const SETTINGS = [
  ["minX", "i64"],
  ["minY", "i64"],
  ["scale", "i64"],
  ["width", "u32"],
  ["mask", "u32"],
  ["limit", "f64"],
  ["reach", "i64"],
  ["count", "u32"],
  ["blockSize", "u32"],
  ["oldCount", "u32"],
  ["oldBlockSize", "u32"],
  ["cells", "u32"],
  ["partitionShift", "u32"],
  ["zoom", "u32"],
  ["low", "u32"],
  ["high", "u32"],
  ["round", "u32"],
  ["nodeSize", "u32"],
  ["firstClusterId", "u32"],
  ["radius", "f64"],
  ["minPoints", "f64"],
];
/** Each array with the size of one element in bytes. */
const ARRAYS = {
  xs: 4,
  ys: 4,
  keys: 4,
  oldXs: 4,
  oldYs: 4,
  oldKeys: 4,
  starts: 4,
  records: 16,
  histogram: 4,
  weights: 4,
  state: 4,
  deciders: 4,
  work: 4,
  queue: 4,
  groups: 4,
  pending: 4,
  waiting: 4,
  sums: 24,
  clusters: 16,
  merges: 8,
  tallies: 128,
  lngs: 8,
  lats: 8,
  rows: 4,
  ids: 4,
  positions: 8,
  doubts: 4,
  nextRows: 4,
  text: 1,
  found: 32,
  slow: 4,
  readings: 128,
};
const SIZE = { u32: 4, i64: 8, f64: 8 };
const WRITE = {
  u32: (view, at, value) => view.setUint32(at, value, true),
  i64: (view, at, value) => view.setBigInt64(at, BigInt(value), true),
  f64: (view, at, value) => view.setFloat64(at, value, true),
};

/** The passes that JavaScript runs itself, numbered as in `src/job.blood`. */
export const PASS = {
  project: 0,
  replayFromPoints: 16,
  markAll: 17,
  writeRows: 18,
  linkParents: 19,
  replayClusters: 20,
  splitNode: 21,
  sortSubtree: 22,
  startTree: 23,
  mergeInOrder: 24,
  replayMerges: 25,
  countItems: 26,
  readFeatures: 27,
  projectFound: 28,
  findFeatures: 29,
  checkRest: 30,
};

/** Named arrays in one piece of kernel memory. */
export class Region {
  /** @param {object} kernel @param {Record<string, number>} sizes Bytes per array. */
  constructor(kernel, sizes) {
    this.sizes = sizes;
    this.at = {};
    let bytes = 0;
    for (const [name, size] of Object.entries(sizes)) {
      this.at[name] = bytes;
      bytes += Math.ceil(size / 128) * 128;
    }
    const { memory, start } = kernel.reserve(bytes);
    this.memory = memory;
    for (const name in sizes) this.at[name] += start;
  }
  get i32() {
    return this.memory.i32;
  }
  get u32() {
    return this.memory.u32;
  }
  /** An array as a job field takes it: the kernel's address for it, and its size in bytes. */
  array(name) {
    return this.part(name, 0, this.sizes[name]);
  }
  part(name, from, bytes) {
    return [this.memory.base + BigInt(this.at[name] + from), bytes];
  }
  ints(name, from, length) {
    return new Int32Array(this.memory.buffer, this.at[name] + from * 4, length);
  }
  words(name, from, length) {
    return new Uint32Array(this.memory.buffer, this.at[name] + from * 4, length);
  }
  floats(name, from, length) {
    return new Float64Array(this.memory.buffer, this.at[name] + from * 8, length);
  }
}

/** A stretch of memory the kernel can read, at address `base` from its side. */
export class Memory {
  constructor(buffer, base) {
    this.attach(buffer, base);
  }
  attach(buffer, base) {
    this.buffer = buffer;
    this.base = base;
    this.i32 = new Int32Array(buffer);
    this.u32 = new Uint32Array(buffer);
    this.view = new DataView(buffer);
  }
}

/** The settings and arrays of the next pass. Assigning to a field writes it to kernel memory. */
export class Job {
  static BYTES = SETTINGS.reduce((sum, [, type]) => sum + SIZE[type], 0) + Object.keys(ARRAYS).length * 16;
  constructor(region, name) {
    this.region = region;
    this.offset = region.at[name];
    this.address = region.memory.base + BigInt(this.offset);
    for (const array of Object.keys(ARRAYS)) this[array] = [16n, 0];
  }
}
{
  let offset = 0;
  for (const [name, type] of SETTINGS) {
    const field = offset;
    const value = Symbol(name);
    Object.defineProperty(Job.prototype, name, {
      get() {
        return this[value];
      },
      set(v) {
        WRITE[type](this.region.memory.view, this.offset + field, (this[value] = v));
      },
    });
    offset += SIZE[type];
  }
  for (const [name, size] of Object.entries(ARRAYS)) {
    const field = offset;
    Object.defineProperty(Job.prototype, name, {
      set([address, bytes]) {
        const { view } = this.region.memory;
        view.setBigUint64(this.offset + field, address, true);
        view.setBigUint64(this.offset + field + 8, BigInt(Math.floor(bytes / size)), true);
      },
    });
    offset += 16;
  }
}
