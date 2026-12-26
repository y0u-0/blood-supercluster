/** Repeatable random numbers from 0 to 1 (mulberry32). */
export function randomFrom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const point = (index, lng, lat) => ({
  type: "Feature",
  properties: { index },
  geometry: { type: "Point", coordinates: [lng, lat] },
});

/** `count` points at the positions that `place` returns. */
export const pointsAt = (count, place) => Array.from({ length: count }, (_, i) => point(i, ...place(i)));

/** Spread over the whole map, like supercluster's own benchmark. */
export function even(count) {
  const random = randomFrom(1);
  return pointsAt(count, () => [-180 + 360 * random(), -80 + 160 * random()]);
}

/** Crowded around 300 cities of different sizes, like most real data. */
export function cities(count) {
  const random = randomFrom(2);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const centers = Array.from({ length: 300 }, () => [
    -170 + 340 * random(),
    -60 + 120 * random(),
    0.02 + 0.5 * random() ** 3,
  ]);
  return pointsAt(count, () => {
    const [lng, lat, spread] = centers[Math.floor(300 * random() ** 2)];
    return [lng + spread * gauss(), lat + spread * gauss()];
  });
}
