import { Job, PASS, Region } from "./job.js";
import { SCALE } from "./projection.js";
import { ROW, ZoomTree } from "./tree.js";

/**
 * Supercluster's own algorithm, zoom by zoom, for options that `Hierarchy` can't take on. Returns
 * the trees by zoom. `xs` and `ys` are supercluster's integer coordinates.
 */
export function buildInOrder(
  kernel,
  xs,
  ys,
  pointIds,
  numPoints,
  { minZoom, maxZoom, radius, extent, minPoints, nodeSize },
) {
  const count = xs.length;
  const region = new Region(kernel, { job: Job.BYTES, waiting: count * 4 });
  const job = new Job(region, "job");
  const trees = new Array(maxZoom + 2);

  const createTree = (rows, items) => {
    const tree = new ZoomTree(kernel, job, items, nodeSize, () => {});
    tree.region = rows;
    tree.region.words("doubts", 0, 1)[0] = 0;
    tree.isSplit = new Uint8Array(2);
    tree.useJob();
    kernel.run(job, PASS.startTree);
    tree.sortAll();
    return tree;
  };

  const points = ZoomTree.regionFor(kernel, count);
  const rows = points.ints("rows", 0, count * ROW);
  for (let i = 0; i < count; i++) {
    const row = i * ROW;
    rows[row] = xs[i];
    rows[row + 1] = ys[i];
    rows[row + 2] = maxZoom + 1;
    rows[row + 3] = pointIds ? pointIds[i] : i;
    rows[row + 4] = -1;
    rows[row + 5] = 1;
  }
  let tree = (trees[maxZoom + 1] = createTree(points, count));
  let spare = null;
  for (let zoom = maxZoom; zoom >= minZoom; zoom--) {
    const next = spare ?? ZoomTree.regionFor(kernel, tree.numItems);
    tree.useJob();
    job.waiting = region.array("waiting");
    job.nextRows = next.array("rows");
    job.zoom = zoom;
    job.high = maxZoom;
    job.radius = (radius / (extent * (1 << zoom))) * SCALE;
    job.minPoints = minPoints;
    job.firstClusterId = numPoints;
    kernel.run(job, PASS.mergeInOrder);
    // The rows are about to be read as the next zoom's own, and no two arrays may overlap.
    job.nextRows = next.part("rows", 0, 0);
    const written = tree.region.words("doubts", 1, 1)[0];
    // Without clusters the next zoom would be the same again, so both share one tree.
    spare = written === tree.numItems ? next : null;
    if (!spare) tree = createTree(next, written);
    trees[zoom] = tree;
  }
  return trees;
}
