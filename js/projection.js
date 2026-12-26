/** The width of the map in supercluster's integer coordinates. */
export const SCALE = 0x40000000;

export const lngX = (lng) => lng / 360 + 0.5;

export const latY = (lat) => {
  const sin = Math.sin((lat * Math.PI) / 180);
  const y = 0.5 - (0.25 * Math.log((1 + sin) / (1 - sin))) / Math.PI;
  return y < 0 ? 0 : y > 1 ? 1 : y;
};
