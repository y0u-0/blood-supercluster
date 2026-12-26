import Supercluster from "supercluster";
import { Hierarchy } from "./hierarchy.js";
import { buildInOrder } from "./ordered.js";
import { latY, lngX } from "./projection.js";
import { TextPoints } from "./text.js";
import { WasmKernel } from "./wasm.js";

/** Supercluster with its index built in Blood. Options, queries and results are unchanged. */
export default class BloodSupercluster extends Supercluster {
  /** What runs the Blood code. */
  static Kernel = WasmKernel;

  load(points) {
    // A reducer is a JavaScript callback for every merged point, so those indexes stay in JavaScript.
    if (this.options.reduce) {
      this._hierarchy = this._text = null;
      return super.load(points);
    }
    const kernel = new this.constructor.Kernel();
    const hierarchy = new Hierarchy(kernel, points.length, this.options);
    if (!this._readPoints(points, hierarchy)) {
      const { lngs, lats, pointIds } = this._readMixedPoints(points);
      return this._loadArrays(lngs, lats, pointIds);
    }
    return this._build(hierarchy, null);
  }

  /**
   * Indexes points given as flat arrays instead of GeoJSON.
   *
   * @param {ArrayLike<number>} lngs @param {ArrayLike<number>} lats
   * @param {{ properties?: object[], ids?: (string | number)[] }} [features] What queries return for each point.
   */
  loadArrays(lngs, lats, { properties, ids = null } = {}) {
    if (lngs.length !== lats.length) throw new RangeError("Expected as many longitudes as latitudes.");
    if (this.options.reduce) throw new TypeError("Indexes with a reducer have to be loaded from GeoJSON.");
    this.props = properties ?? new Array(lngs.length).fill(null);
    this.ids = ids;
    this.numPoints = lngs.length;
    return this._loadArrays(lngs, lats, null);
  }

  /**
   * Indexes a GeoJSON file from its bytes, without turning it into objects first. The result is the
   * same as `load(JSON.parse(text).features)`, except that a mistake inside a feature's properties
   * only shows when a query returns that feature. Don't change `bytes` while the index is in use.
   *
   * @param {Uint8Array} bytes A FeatureCollection, or an array of features.
   */
  loadBytes(bytes) {
    const kernel = new this.constructor.Kernel();
    const text = this.options.reduce ? null : TextPoints.read(kernel, bytes);
    if (!text) {
      const parsed = JSON.parse(new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes));
      return this.load(Array.isArray(parsed) ? parsed : parsed.features);
    }
    const hierarchy = new Hierarchy(kernel, text.count, this.options, text);
    Object.assign(this, { props: [], ids: text.hasIds ? [] : null, numPoints: text.count });
    this._build(hierarchy, null);
    this._text = text;
    return this;
  }

  _loadArrays(lngs, lats, pointIds) {
    const hierarchy = new Hierarchy(new this.constructor.Kernel(), lngs.length, this.options);
    hierarchy.lngs.set(lngs);
    hierarchy.lats.set(lats);
    return this._build(hierarchy, pointIds);
  }

  /** @param {Uint32Array | null} pointIds Each point's place among the features, if some had no geometry. */
  _build(hierarchy, pointIds) {
    const { options, numPoints } = this;
    this._hierarchy = hierarchy;
    this._text = null;
    this.coords = null;
    this._placeOf = pointIds && new Map(Array.from(pointIds, (id, place) => [id, place]));
    if (hierarchy.count > 0) hierarchy.project();
    if (Hierarchy.canBuild(options, hierarchy.count) && hierarchy.isInBounds) {
      this.trees = hierarchy.build().createTrees(numPoints, pointIds);
    } else {
      const { kernel, region, count } = hierarchy;
      const xs = region.ints("xs0", 0, count).slice();
      const ys = region.ints("ys0", 0, count).slice();
      this.trees = buildInOrder(kernel, xs, ys, pointIds, numPoints, options);
    }
    return this;
  }

  /** Reads single points with a geometry, which is nearly all there is. Returns false on anything else. */
  _readPoints(points, hierarchy) {
    const count = points.length;
    const { lngs, lats } = hierarchy;
    const props = new Array(count);
    let ids = null;
    for (let i = 0; i < count; i++) {
      const point = points[i];
      const { geometry } = point;
      if (!geometry || geometry.type === "MultiPoint") return false;
      const { coordinates } = geometry;
      lngs[i] = coordinates[0];
      lats[i] = coordinates[1];
      props[i] = point.properties;
      if (point.id !== undefined) (ids ??= new Array(count))[i] = point.id;
    }
    Object.assign(this, { props, ids, numPoints: count });
    return true;
  }

  /** Reads any mix of features: a MultiPoint counts as several points, and one without geometry only takes up an id. */
  _readMixedPoints(points) {
    const lngs = [];
    const lats = [];
    const pointIds = [];
    const props = [];
    let ids = null;
    for (const point of points) {
      const { geometry } = point;
      if (!geometry) {
        props.length++;
        continue;
      }
      for (const [lng, lat] of geometry.type === "MultiPoint" ? geometry.coordinates : [geometry.coordinates]) {
        pointIds.push(props.length);
        lngs.push(lng);
        lats.push(lat);
        if (point.id !== undefined) (ids ??= [])[props.length] = point.id;
        props.push(point.properties);
      }
    }
    Object.assign(this, { props, ids, numPoints: props.length });
    return { lngs, lats, pointIds: Uint32Array.from(pointIds) };
  }

  _featureJSON(data, k) {
    this._expose(data, k);
    return super._featureJSON(data, k);
  }

  _addTileFeatures(ids, data, x, y, z2, tile, raw) {
    for (const id of ids) this._expose(data, id * this.stride);
    super._addTileFeatures(ids, data, x, y, z2, tile, raw);
  }

  /**
   * Supercluster's queries read a point's exact projected position from `coords`, and its properties
   * and id from `props` and `ids`. Working them all out would slow down loading, so this puts a
   * point's there when a query is about to read them.
   */
  _expose(data, k) {
    if (!this._hierarchy || data[k + 5] > 1) return;
    const id = data[k + 3];
    this.coords ??= new Float64Array(this.numPoints * 2);
    // Still 0 if no query has read this point. It is also 0 at longitude -180, where doing it again is harmless.
    if (this.coords[2 * id] !== 0) return;
    const place = this._placeOf ? this._placeOf.get(id) : id;
    const [lng, lat] = this._hierarchy.position(place);
    this.coords[2 * id] = lngX(lng);
    this.coords[2 * id + 1] = latY(lat);
    if (!this._text || this.props[id] !== undefined) return;
    this.props[id] = this._text.properties(id);
    if (this.ids) this.ids[id] = this._text.id(id);
  }
}
