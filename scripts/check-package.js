// Runs before `npm pack` and `npm publish`: build/ is not in Git, so a clean checkout would pack without it.
try {
  const { default: Supercluster } = await import("../js/index.js");
  const [point] = new Supercluster().loadArrays([1], [2]).getClusters([-180, -85, 180, 85], 0);
  if (point?.geometry.type !== "Point") throw new Error("the index lost its only point.");
} catch (error) {
  console.error(`Not ready to pack: ${error.message}\nRun build.sh first.`);
  process.exit(1);
}
