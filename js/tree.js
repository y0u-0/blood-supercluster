import KDBush from "kdbush";
import { PASS, Region } from "./job.js";

/** Numbers per item in supercluster's rows. */
export const ROW = 6;
/** Subtrees that a full sort hands out to threads. */
const PARALLEL_DEPTH = 6;
/** The area of the whole map in supercluster's integer coordinates. */
const WHOLE_MAP = 2 ** 60;
/** Below this many items, starting threads costs more than they save. */
export const MIN_PARALLEL = 20000;

/**
 * One zoom's items and their KD-tree, as supercluster's queries read a KDBush.
 *
 * A query sorts the tree only below the nodes it visits. That gives the same results in the same
 * order, because sorting one node never depends on what is above or beside it being finished.
 */
export class ZoomTree {
  /** @param {(tree: ZoomTree) => void} layOut Reserves `region` and fills in the rows. */
  constructor(kernel, job, numItems, nodeSize, layOut) {
    Object.assign(this, { kernel, job, numItems, layOut, region: null, sorted: false });
    // The same limits as in kdbush.
    this.nodeSize = Math.min(Math.max(+nodeSize, 2), 65535);
  }

  static regionFor(kernel, items) {
    return new Region(kernel, { rows: items * ROW * 4, ids: items * 4, positions: items * 8, doubts: 16 });
  }

  prepare() {
    if (this.isSplit) return;
    // The rows may be there already, from laying out a zoom above this one.
    if (!this.region) this.layOut(this);
    this.region.words("doubts", 0, 1)[0] = 0;
    // Nodes are numbered from 1, and the children of node n are 2n and 2n + 1.
    let nodes = 2;
    for (let items = this.numItems; items - 1 > this.nodeSize; items >>= 1) nodes *= 2;
    this.isSplit = new Uint8Array(nodes);
  }

  /** Supercluster's rows of six numbers per item. */
  get data() {
    this.prepare();
    return this.region.ints("rows", 0, this.numItems * ROW);
  }
  get ids() {
    this.prepare();
    return this.region.words("ids", 0, this.numItems);
  }
  get coords() {
    this.prepare();
    return this.region.ints("positions", 0, this.numItems * 2);
  }

  useJob() {
    const { job, region } = this;
    for (const name of ["rows", "ids", "positions", "doubts"]) job[name] = region.array(name);
    job.count = this.numItems;
    job.blockSize = Math.max(1, this.numItems);
    job.nodeSize = this.nodeSize;
  }

  splitNode(node) {
    const depth = 31 - Math.clz32(node);
    this.useJob();
    this.job.round = depth;
    this.kernel.run(this.job, PASS.splitNode, node - 2 ** depth);
    this.isSplit[node] = 1;
    this.checkDoubts();
  }

  /** Sorts whatever queries have left unsorted. */
  sortAll() {
    this.prepare();
    if (this.sorted) return;
    this.useJob();
    const { job, kernel, isSplit } = this;
    if (!isSplit[1] && kernel.blocks > 1 && this.numItems >= MIN_PARALLEL) {
      for (job.round = 0; job.round < PARALLEL_DEPTH; job.round++) kernel.runAll(job, PASS.splitNode, 2 ** job.round);
      kernel.runAll(job, PASS.sortSubtree, 2 ** PARALLEL_DEPTH);
    } else {
      const nodes = [1];
      while (nodes.length > 0) {
        const node = nodes.pop();
        if (isSplit[node]) {
          nodes.push(2 * node, 2 * node + 1);
          continue;
        }
        const depth = 31 - Math.clz32(node);
        job.round = depth;
        kernel.run(job, PASS.sortSubtree, node - 2 ** depth);
      }
    }
    this.sorted = true;
    this.checkDoubts();
  }

  /** Lets kdbush build the tree if one of our logarithms may have rounded differently from JavaScript's. */
  checkDoubts() {
    const doubts = this.region.words("doubts", 0, 1);
    if (doubts[0] === 0) return;
    doubts[0] = 0;
    const { data, numItems } = this;
    const tree = new KDBush(numItems, this.nodeSize, Int32Array);
    for (let i = 0; i < numItems; i++) tree.add(data[i * ROW], data[i * ROW + 1]);
    tree.finish();
    this.ids.set(tree.ids);
    this.coords.set(tree.coords);
    this.sorted = true;
  }

  /** Sorts below one node if no query has needed that yet. */
  ensureSplit(node) {
    if (!this.sorted && !this.isSplit[node]) this.splitNode(node);
  }

  /** The ids in a box, in kdbush's order. */
  range(minX, minY, maxX, maxY) {
    this.prepare();
    // Going node by node only pays off for a small part of the map.
    if (!this.sorted && (maxX - minX) * (maxY - minY) > WHOLE_MAP / 8) this.sortAll();
    const { ids, coords, nodeSize } = this;
    const found = [];
    const stack = [1, 0, this.numItems - 1];
    while (stack.length > 0) {
      const right = stack.pop();
      const left = stack.pop();
      const node = stack.pop();
      if (right - left <= nodeSize) {
        for (let i = left; i <= right; i++) {
          const x = coords[2 * i];
          const y = coords[2 * i + 1];
          if (x >= minX && x <= maxX && y >= minY && y <= maxY) found.push(ids[i]);
        }
        continue;
      }
      this.ensureSplit(node);
      const middle = (left + right) >> 1;
      const x = coords[2 * middle];
      const y = coords[2 * middle + 1];
      if (x >= minX && x <= maxX && y >= minY && y <= maxY) found.push(ids[middle]);
      const alongY = isAlongY(node);
      if (alongY ? minY <= y : minX <= x) stack.push(2 * node, left, middle - 1);
      if (alongY ? maxY >= y : maxX >= x) stack.push(2 * node + 1, middle + 1, right);
    }
    return found;
  }

  /** The ids within a radius, in kdbush's order. */
  within(qx, qy, r) {
    this.prepare();
    const { ids, coords, nodeSize } = this;
    const limit = r * r;
    const found = [];
    const stack = [1, 0, this.numItems - 1];
    while (stack.length > 0) {
      const right = stack.pop();
      const left = stack.pop();
      const node = stack.pop();
      if (right - left <= nodeSize) {
        for (let i = left; i <= right; i++)
          if (squaredDistance(coords[2 * i], coords[2 * i + 1], qx, qy) <= limit) found.push(ids[i]);
        continue;
      }
      this.ensureSplit(node);
      const middle = (left + right) >> 1;
      const x = coords[2 * middle];
      const y = coords[2 * middle + 1];
      if (squaredDistance(x, y, qx, qy) <= limit) found.push(ids[middle]);
      const alongY = isAlongY(node);
      if (alongY ? qy - r <= y : qx - r <= x) stack.push(2 * node, left, middle - 1);
      if (alongY ? qy + r >= y : qx + r >= x) stack.push(2 * node + 1, middle + 1, right);
    }
    return found;
  }
}

/** Every other level of the tree splits along y, starting below the root. */
function isAlongY(node) {
  return ((31 - Math.clz32(node)) & 1) === 1;
}

function squaredDistance(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}
