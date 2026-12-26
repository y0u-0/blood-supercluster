import { Job, PASS, Region } from "./job.js";
import { latY, lngX, SCALE } from "./projection.js";
import { MIN_PARALLEL, ZoomTree } from "./tree.js";

const PADDING = 8;
/** Sizes that `src/build.blood` and `src/grid.blood` count on. */
const PARTITIONS = 512;
const SAMPLE = 8192;
const TALLY_WORDS = 32;
const ZOOM_WORDS = 3;
const PLAN_BYTES = Job.BYTES + 9 * 16 + 31 * 8 + 10 * 4;
/** Fields of `Tally` in `src/job.blood`, counted in 32-bit words. */
const TALLY = { doubtful: 11, minX: 13, maxX: 14, minY: 15, maxY: 16 };

/** The arrays that every pass finds in the same place. */
const JOB_ARRAYS = [
  "lngs",
  "lats",
  "weights",
  "starts",
  "state",
  "deciders",
  "work",
  "queue",
  "groups",
  "pending",
  "waiting",
  "sums",
  "clusters",
  "merges",
  "histogram",
  "tallies",
];

/** Zooms with at most 1 in this many of the points are laid out together. */
const SMALL = 4;

/**
 * The clusters of `count` points at every zoom.
 *
 * Building it keeps each point's position and, per zoom, the clusters that were made and the items
 * they took. That is enough to lay out any zoom later, which happens when a query needs it.
 *
 * It takes on options for which clusters don't depend on the order of a KD-tree; see `canBuild`.
 */
export class Hierarchy {
  /** @param {TextPoints} [text] Where the points are, if not in `lngs` and `lats`. */
  constructor(kernel, count, { minZoom, maxZoom, radius, extent, nodeSize }, text = null) {
    Object.assign(this, { kernel, count, minZoom, maxZoom, nodeSize, text });
    this.radii = Array.from({ length: maxZoom + 1 }, (_, z) => (radius / (extent * (1 << z))) * SCALE);
    this.blocks = count >= MIN_PARALLEL ? kernel.blocks : 1;
    this.maxCells = Math.max(4 * count, 4096);

    const rows = Math.max(count, SAMPLE) + PADDING;
    const { blocks } = this;
    const columns = Object.fromEntries(
      ["xs0", "ys0", "keys0", "xs1", "ys1", "keys1", "xs2", "ys2", "keys2"].map((name) => [name, rows * 4]),
    );
    this.region = new Region(kernel, {
      plan: PLAN_BYTES,
      zooms: (maxZoom + 2) * ZOOM_WORDS * 4,
      lngs: text ? 0 : rows * 8,
      lats: text ? 0 : rows * 8,
      clusters: count * 16,
      merges: count * 8,
      ...columns,
      weights: rows * 4,
      starts: (this.maxCells + 4) * 4,
      state: rows * 4,
      deciders: rows * 4,
      work: rows * 4,
      queue: rows * 4,
      pending: rows * 4,
      waiting: rows * 4,
      // One thread never needs more than one sum per two items. Blocks each need room for all they might make.
      sums: rows * (blocks > 1 ? 36 : 16),
      histogram: (blocks + 1) * PARTITIONS * 4,
      groups: blocks * 33 * 4,
      tallies: (Math.max(blocks, text?.blocks ?? 0) + 1) * TALLY_WORDS * 4,
    });
    const job = (this.job = new Job(this.region, "plan"));
    for (const name of JOB_ARRAYS) job[name] = this.region.array(name);
    /** Per zoom: how many items it has, and where its clusters and merges end in the logs. */
    this.zooms = new Array(maxZoom + 2);
  }

  /** The input positions, for the caller to fill in before `build`. */
  get lngs() {
    return this.inputs().lngs;
  }
  get lats() {
    return this.inputs().lats;
  }
  inputs() {
    const { region, count } = this;
    // Growing WebAssembly memory leaves older views empty.
    if (this.views?.lngs.buffer !== region.memory.buffer)
      this.views = { lngs: region.floats("lngs", 0, count), lats: region.floats("lats", 0, count) };
    return this.views;
  }

  /** A point's longitude and latitude. */
  position(point) {
    return this.text ? this.text.position(point) : [this.lngs[point], this.lats[point]];
  }

  /** Works out all zooms. Call `project` first. */
  build() {
    const { kernel, region, count, minZoom, maxZoom } = this;
    const { view } = region.memory;
    let at = region.at.plan + Job.BYTES;
    for (const set of [0, 1, 2])
      for (const name of ["xs", "ys", "keys"]) {
        const [address, bytes] = region.array(name + set);
        view.setBigUint64(at, address, true);
        view.setBigUint64(at + 8, BigInt(bytes / 4), true);
        at += 16;
      }
    this.radii.forEach((radius, zoom) => view.setFloat64(at + zoom * 8, radius, true));
    at += 31 * 8;
    for (const value of [
      this.minX,
      this.minY,
      this.maxX,
      this.maxY,
      count,
      this.maxCells,
      minZoom,
      maxZoom,
      this.blocks,
    ]) {
      view.setInt32(at, value, true);
      at += 4;
    }
    kernel.build(region.array("plan"), region.array("zooms"));
    const zooms = region.words("zooms", 0, (maxZoom + 2) * ZOOM_WORDS);
    for (let zoom = maxZoom + 1; zoom >= minZoom; zoom--) {
      const [items, clusters, merges] = zooms.subarray(zoom * ZOOM_WORDS);
      this.zooms[zoom] = { items, clusters, merges };
    }
    return this;
  }

  /** Runs a pass over every block of the current items. */
  pass(pass, blocks = this.usedBlocks) {
    if (blocks > 1) this.kernel.runAll(this.job, pass, blocks);
    else this.kernel.run(this.job, pass, 0);
  }

  split(count) {
    const blocks = count >= MIN_PARALLEL ? this.blocks : 1;
    return Math.max(1, Math.ceil(count / blocks));
  }

  /** Turns the input positions into supercluster's integer coordinates. */
  project() {
    const {
      job,
      count,
      text,
      region: { at, i32, u32 },
    } = this;
    this.useColumns();
    job.oldCount = count;
    job.oldBlockSize = this.split(count);
    this.usedBlocks = text ? text.blocks : Math.ceil(count / job.oldBlockSize);
    if (text) text.projectInto(job);
    else this.pass(PASS.project);
    const xs = at.xs0 >> 2;
    const ys = at.ys0 >> 2;
    const waiting = at.waiting >> 2;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let b = 0; b < this.usedBlocks; b++) {
      const t = (at.tallies >> 2) + b * TALLY_WORDS;
      minX = Math.min(minX, i32[t + TALLY.minX]);
      maxX = Math.max(maxX, i32[t + TALLY.maxX]);
      minY = Math.min(minY, i32[t + TALLY.minY]);
      maxY = Math.max(maxY, i32[t + TALLY.maxY]);
      const from = waiting + (text ? text.starts[b] : b * job.oldBlockSize);
      for (let n = from; n < from + u32[t + TALLY.doubtful]; n++) {
        const i = u32[n];
        const [lng, lat] = this.position(i);
        const x = (i32[xs + i] = (lngX(lng) - 0.5) * SCALE);
        const y = (i32[ys + i] = (latY(lat) - 0.5) * SCALE);
        minX = Math.min(minX, x | 0);
        maxX = Math.max(maxX, x | 0);
        minY = Math.min(minY, y | 0);
        maxY = Math.max(maxY, y | 0);
      }
    }
    Object.assign(this, { minX, maxX, minY, maxY });
  }

  /** Points the job at the input's columns, and at a second set to work in. */
  useColumns() {
    const { job } = this;
    for (const name of ["Xs", "Ys", "Keys"]) {
      job[`old${name}`] = this.region.array(`${name.toLowerCase()}0`);
      job[name.toLowerCase()] = this.region.array(`${name.toLowerCase()}1`);
    }
  }

  /**
   * Whether supercluster's options and these points give the same clusters in any order of visits.
   * With `minPoints` above 2, or sums too large to be exact, the order of the KD-tree shows.
   */
  static canBuild({ minPoints, radius, extent, minZoom, maxZoom }, count) {
    const widest = radius / (extent * (1 << minZoom));
    return (
      minPoints <= 2 &&
      Number.isInteger(minZoom) &&
      Number.isInteger(maxZoom) &&
      minZoom >= 0 &&
      widest > 0 &&
      widest < 1 &&
      count < 2 ** 23
    );
  }
  /** Points this far out could end up next to the mark for items that are gone. */
  get isInBounds() {
    return this.minX >= -SCALE && this.maxX <= SCALE && this.minY >= -SCALE && this.maxY <= SCALE;
  }

  /** The trees that queries read, by zoom. `pointIds` holds each point's id if they are not simply counted. */
  createTrees(numPoints, pointIds) {
    Object.assign(this, { numPoints, pointIds });
    const { zooms, minZoom, maxZoom } = this;
    const trees = (this.trees = new Array(maxZoom + 2));
    for (let zoom = maxZoom + 1; zoom >= minZoom; zoom--) {
      // Supercluster shares one tree between zooms when nothing merges from one to the next.
      if (zoom <= maxZoom && zooms[zoom].items === zooms[zoom + 1].items) trees[zoom] = trees[zoom + 1];
      else
        trees[zoom] = new ZoomTree(this.kernel, this.job, zooms[zoom].items, this.nodeSize, (tree) =>
          this.layOut(tree, zoom),
        );
    }
    return trees;
  }

  /** Lays out one zoom, and while it is there every zoom below that is small. */
  layOut(tree, zoom) {
    const { job, kernel, count, trees, maxZoom, minZoom } = this;
    job.firstClusterId = this.numPoints;
    this.useColumns();
    job.oldCount = count;
    if (this.replayed === undefined || this.replayed < zoom) {
      if (this.pointIds) this.region.words("queue", 0, count).set(this.pointIds);
      job.round = this.pointIds ? 1 : 0;
      job.oldBlockSize = this.split(count);
      this.pass(PASS.replayFromPoints, Math.ceil(count / job.oldBlockSize));
      kernel.run(job, PASS.markAll);
      kernel.run(job, PASS.countItems);
      this.replayed = maxZoom + 1;
    }
    this.replayTo(zoom);
    this.writeTree(tree, zoom);
    if (tree.numItems > count / SMALL) return;
    for (let lower = zoom - 1; lower >= minZoom; lower--) {
      if (trees[lower] === trees[lower + 1] || trees[lower].region) continue;
      this.replayTo(lower);
      this.writeTree(trees[lower], lower);
    }
  }

  replayTo(zoom) {
    const { job, kernel } = this;
    while (this.replayed > zoom) {
      this.replayed--;
      if (!this.useLogs(this.replayed)) continue;
      this.pass(PASS.replayClusters, this.splitLogs());
      kernel.run(job, PASS.replayMerges);
      kernel.run(job, PASS.countItems);
    }
  }

  writeTree(tree, zoom) {
    const { job, kernel, count, zooms, minZoom } = this;
    tree.region = ZoomTree.regionFor(kernel, tree.numItems);
    for (const name of ["rows", "ids", "positions", "doubts"]) job[name] = tree.region.array(name);
    job.zoom = zoom;
    job.count = Math.ceil(count / 32);
    job.blockSize = Math.ceil(this.split(count) / 32);
    this.pass(PASS.writeRows, Math.ceil(job.count / job.blockSize));
    let next = zoom - 1;
    while (next >= minZoom && zooms[next].items === zooms[zoom].items) next--;
    if (next < minZoom) return;
    this.useLogs(next);
    this.pass(PASS.linkParents, this.splitLogs());
  }

  /** Splits the logs that `useLogs` chose into blocks and returns how many. */
  splitLogs() {
    const { job } = this;
    job.blockSize = this.split(this.logLength);
    return Math.ceil(this.logLength / job.blockSize);
  }

  /** Points the job at one zoom's part of the logs. Returns whether there is anything in it. */
  useLogs(zoom) {
    const {
      job,
      region,
      zooms: { [zoom]: here, [zoom + 1]: above },
    } = this;
    job.zoom = zoom;
    job.clusters = region.part("clusters", above.clusters * 16, (here.clusters - above.clusters) * 16);
    job.merges = region.part("merges", above.merges * 8, (here.merges - above.merges) * 8);
    // A zoom never makes more clusters than it takes items.
    this.logLength = here.merges - above.merges;
    return this.logLength > 0;
  }
}
