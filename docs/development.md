# Build and test

You need these programs:

- Blood 0.0.24
- Node 26
- LLVM's `clang` and `wasm-ld`

On macOS, run `brew install llvm lld`. Then point the build at the two programs:

```sh
export BLOOD_WASM_CC="$(brew --prefix llvm)/bin/clang"
export BLOOD_WASM_LD="$(brew --prefix lld)/bin/wasm-ld"
```

Build both versions:

```sh
npm ci
npm run build
```

## Test

| Command | What it tests |
|---|---|
| `npm test` | WebAssembly |
| `npm run test:native` | Native |

Each command takes about 35 seconds. The tests load the same points here and in supercluster, then compare every zoom row by
row. They also run supercluster's own tests, and load 6,000 damaged GeoJSON files.

## Measure the speed

```sh
npm run bench -- cities file load
```

| Argument | Values |
|---|---|
| Points | `cities`: crowded around 300 cities. `even`: spread over the world |
| Source | `file`: the bytes of a GeoJSON file. `memory`: parsed features and arrays |
| Work | `load`: only loading. `zooms`: loading, then the work that is left for the first query at each zoom |

The numbers in the README are the medians of 15 runs, or 3 for supercluster. Close other programs before you measure, because
the native version uses every core.

## Find your way around

| Path | What it does |
|---|---|
| `src/text.blood` | Reads points straight from GeoJSON bytes |
| `src/project.blood` | Turns longitude and latitude into map positions |
| `src/grid.blood` | Sorts points into a grid, so that neighbours are close together in memory |
| `src/merge.blood` | Merges points at one zoom |
| `src/build.blood` | Decides what to do at each zoom |
| `src/level.blood`, `src/kdtree.blood` | Prepare a zoom when a query needs it |
| `src/ordered.blood` | Supercluster's own steps, for `minPoints` above 2 |
| `src/job.blood` | The functions that JavaScript calls, and the memory they share |
| `js/index.js` | The public class, which extends supercluster |
| `js/wasm.js`, `js/native.js` | Run the Blood code in WebAssembly or on all cores |
