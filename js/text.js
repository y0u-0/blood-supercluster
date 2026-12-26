import { Job, PASS, Region } from "./job.js";

const NOWHERE = 0xffffffff;
/** Fields of `Reading` and `Found` in `src/text.blood`, counted in 32-bit words. */
const READING_WORDS = 32;
const READING = { first: 0, next: 1, count: 2, status: 3, slow: 4, hasIds: 5, end: 6 };
const FOUND_WORDS = 8;
const FOUND = { propertiesFrom: 4, propertiesTo: 5, idFrom: 6, idTo: 7 };
/** The fewest bytes a point feature takes, as in `src/text.blood`. */
const SMALLEST = 50;
/** Below this size a file is read on one thread. */
const MIN_PARALLEL = 1 << 18;

/** The points of a GeoJSON file, as found by the kernel. */
export class TextPoints {
  /** Returns null for a file that has to go through `JSON.parse`. */
  static read(kernel, bytes) {
    // The kernel keeps places in the text in 32 bits.
    if (bytes.length === 0 || bytes.length >= NOWHERE) return null;
    const points = new TextPoints(kernel, bytes);
    return points.find() ? points : null;
  }

  constructor(kernel, bytes) {
    this.kernel = kernel;
    this.bytes = bytes;
    this.decoder = new TextDecoder("utf-8", { ignoreBOM: true });
    const blocks = bytes.length < MIN_PARALLEL ? 1 : kernel.blocks;
    this.blockSize = Math.ceil(bytes.length / blocks);
    this.blocks = Math.ceil(bytes.length / this.blockSize);
    /** Room for each block's features. */
    this.room = Math.floor(this.blockSize / SMALLEST) + 1;
    const text = kernel.share(bytes);
    this.region = new Region(kernel, {
      job: Job.BYTES,
      readings: this.blocks * READING_WORDS * 4,
      found: this.blocks * this.room * FOUND_WORDS * 4,
      slow: this.blocks * this.room * 8,
    });
    this.job = new Job(this.region, "job");
    this.job.text = text;
    for (const name of ["readings", "found", "slow"]) this.job[name] = this.region.array(name);
    this.job.blockSize = this.blockSize;
  }

  reading(block, field) {
    return this.region.u32[(this.region.at.readings >> 2) + block * READING_WORDS + READING[field]];
  }
  setReading(block, field, value) {
    this.region.u32[(this.region.at.readings >> 2) + block * READING_WORDS + READING[field]] = value;
  }

  find() {
    const { kernel, job, blocks, blockSize, bytes } = this;
    kernel.run(job, PASS.findFeatures);
    if (this.reading(0, "status") !== 0) return false;
    let start = this.reading(0, "first");
    let end = bytes[start] === 0x5d ? start + 1 : 0;
    if (end === 0) {
      for (let b = 0; b < blocks; b++)
        this.setReading(b, "first", b === Math.floor(start / blockSize) ? start : NOWHERE);
      if (blocks > 1) kernel.runAll(job, PASS.readFeatures, blocks);
      else kernel.run(job, PASS.readFeatures);
    }
    this.starts = [];
    this.count = 0;
    this.hasIds = false;
    // Follow the features from block to block. Where a block guessed wrong, read it again.
    for (let b = 0; b < blocks; b++) {
      this.starts.push(this.count);
      if (end > 0 || start >= (b + 1) * blockSize) {
        this.setReading(b, "count", 0);
        this.setReading(b, "slow", 0);
        continue;
      }
      if (this.reading(b, "first") !== start) {
        this.setReading(b, "first", start);
        kernel.run(job, PASS.readFeatures, b);
      }
      if (this.reading(b, "status") !== 0) return false;
      this.count += this.reading(b, "count");
      this.hasIds ||= this.reading(b, "hasIds") !== 0;
      start = this.reading(b, "next");
      end = this.reading(b, "end");
    }
    if (end === 0) return false;
    this.setReading(0, "end", end);
    kernel.run(job, PASS.checkRest);
    if (this.reading(0, "status") !== 0) return false;
    this.readSlowNumbers();
    return true;
  }

  /** Has JavaScript read the numbers that the kernel left to it. */
  readSlowNumbers() {
    const { blocks, room, region, bytes } = this;
    for (let b = 0; b < blocks; b++) {
      const slow = region.words("slow", 2 * b * room, 2 * this.reading(b, "slow"));
      for (let n = 0; n < slow.length; n += 2) {
        const from = slow[n + 1];
        const text = this.decoder.decode(bytes.subarray(from, bytes.indexOf(0x5d, from)));
        region.floats("found", (b * room + slow[n]) * (FOUND_WORDS / 2), 2).set(JSON.parse(`[${text}]`).slice(0, 2));
      }
    }
  }

  /** Projects the points into a hierarchy's columns, which `job` points at. */
  projectInto(job) {
    const { blocks, starts, blockSize, kernel } = this;
    for (let b = 0; b < blocks; b++) this.setReading(b, "next", starts[b]);
    for (const name of ["readings", "found"]) job[name] = this.region.array(name);
    job.blockSize = blockSize;
    if (blocks > 1) kernel.runAll(job, PASS.projectFound, blocks);
    else kernel.run(job, PASS.projectFound);
  }

  position(point) {
    return this.region.floats("found", this.row(point) * (FOUND_WORDS / 2), 2);
  }
  properties(point) {
    return this.parse(this.found(point, "propertiesFrom"), this.found(point, "propertiesTo"));
  }
  id(point) {
    return this.parse(this.found(point, "idFrom"), this.found(point, "idTo"));
  }

  /** Where a point is among the found ones. */
  row(point) {
    const { starts, room } = this;
    let block = starts.length - 1;
    while (starts[block] > point) block--;
    return block * room + point - starts[block];
  }
  found(point, field) {
    return this.region.u32[(this.region.at.found >> 2) + this.row(point) * FOUND_WORDS + FOUND[field]];
  }

  parse(from, to) {
    return to === 0 ? undefined : JSON.parse(this.decoder.decode(this.bytes.subarray(from, to)));
  }
}
