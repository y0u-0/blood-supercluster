import type { GeoJsonProperties } from "geojson";
import Supercluster, { type AnyProps } from "supercluster";

export type * from "supercluster";

/** What queries return for each point. Leave both out if positions and counts are enough. */
export interface PointData<P> {
  properties?: readonly P[];
  ids?: readonly (string | number)[];
}

/** Supercluster with its index built in Blood. Options, queries and results are unchanged. */
export default class BloodSupercluster<
  P extends GeoJsonProperties = AnyProps,
  C extends GeoJsonProperties = AnyProps,
> extends Supercluster<P, C> {
  /**
   * Loads a GeoJSON file from its bytes, without `JSON.parse`. The file is a FeatureCollection or an array of
   * features. Don't change `bytes` while you use the index.
   */
  loadBytes(bytes: Uint8Array): this;

  /** Loads points from flat arrays. Throws a TypeError if the index has a `reduce` option. */
  loadArrays(lngs: ArrayLike<number>, lats: ArrayLike<number>, data?: PointData<P>): this;
}
