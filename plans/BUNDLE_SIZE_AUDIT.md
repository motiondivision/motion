# Motion bundle size audit

14 December 2026 · Motion 15.0.2 · [`559d53523`](https://github.com/motiondivision/motion/commit/559d53523)

**Start with async `LazyMotion` and lightweight `Reorder`.** Both can shed code without changing how callers import Motion. For hook-only apps built with esbuild splitting, an existing entry point offers the largest immediate saving.

All sizes are **gzip bytes**. Initial means the entry plus every statically imported chunk. Total includes deferred chunks, compressed individually. The first two rows below affect different imports. The controls and registry changes overlap. **Do not sum the rows.**

## Prototype results

All six changes are in the working tree. The results here use the built packages together, with the same consumer entries on both revisions. The one import change is explicit in the controls row. Rows below that point to "probe" measurements refer to the original isolated experiments.

| Consumer | Initial before | Initial prototype | Saved initially | Total before → prototype |
| --- | ---: | ---: | ---: | ---: |
| Async `m + LazyMotion + domAnimation` | 13,277 | 6,895 | **6,382** | 34,836 → 34,420 |
| Async `m + LazyMotion + domMax` | 13,423 | 6,950 | **6,473** | 51,123 → 50,776 |
| Lightweight `Reorder(m) + LazyMotion` | 14,218 | 11,899 | **2,319** | Same as initial |
| Async `domAnimation` with `useAnimationControls` switched to `motion/react-m` | 28,449 | 7,173 | **21,276** | 34,685 → 34,699 |
| Same with the original `motion/react` hook | 28,449 | 26,209 | **2,240** | 34,685 → 35,000 |
| `animateLayout` | 36,319 | 32,337 | **3,982** | Same as initial |
| `animateValue` | 16,098 | 11,663 | **4,435** | Same as initial |
| `animateSingleValue` | 19,695 | 15,276 | **4,419** | Same as initial |
| `useFollowValue` | 8,297 | 6,078 | **2,219** | Same as initial |
| `followValue` | 7,926 | 5,699 | **2,227** | Same as initial |
| Vanilla `drag` | 27,579 | 16,757 | **10,822** | Same as initial |

### What changed

1. [Feature definitions](../packages/motion-dom/src/render/feature-definitions.ts) and [transform group state](../packages/motion-dom/src/animation/waapi/transforms/registry.ts) now live separately from the renderer and scheduler. The initial async chunks omit the frame loop. Most of this saving defers work until the feature import resolves.
2. [Reorder.Item](../packages/framer-motion/src/components/Reorder/Item.tsx) subscribes to both axes directly to calculate z-index. Full Reorder also shrank by 175 B initially.
3. The [new controls hook](../packages/framer-motion/src/animation/hooks/use-animation.ts) uses the animation state installed by the loaded feature. For async LazyMotion, change the controls import to `import { useAnimationControls } from "motion/react-m"` and continue passing the result to the component's `animate` prop. Calls before subscription have no targets. The hook alone weighs 492 B. Keep `motion/react` for manual subscribers without animation state. A trial that put the driver on every `VisualElement` grew its standalone import from 6,383 B to 22,689 B. The opt-in hook keeps it at 6,385 B.
4. [Property animation callers](../packages/motion-dom/src/animation/animate/multi-value.ts) supply transform composition. Scalar and projection tracks can omit it. Full `animate` shrank by 4 B.
5. [Followers](../packages/motion-dom/src/value/follow-value.ts) supply the shared tween generator with a numeric mixer. Adding `useScroll` retains 2,150 B of savings for `useFollowValue`.
6. [Vanilla drag](../packages/motion-dom/src/gestures/drag/release.ts) uses the numeric follower driver for inertia. The component path and development inspector retain the property animator. The numeric path samples interrupted momentum at the time of the next press and converts outstanding CSS offsets to pixels. Test coverage includes snap, constraints, external values, completion, interrupted velocity and simultaneous transforms. This is the highest-risk change.

### Costs and limits

| Consumer | Initial before → prototype | Extra bytes |
| --- | ---: | ---: |
| `drag + animate` | 34,604 → 35,432 | 828 |
| `animateLayout + animate` | 42,178 → 42,217 | 39 |
| `motion.div` | 34,393 → 34,505 | 112 |
| `motion.div + useFollowValue` | 35,549 → 35,695 | 146 |
| Static `m + LazyMotion + domAnimation` | 33,037 → 33,158 | 121 |
| All vanilla exports | 70,924 → 71,422 | 498 |
| All React exports | 88,168 → 88,631 | 463 |

The [scenario budgets](../dev/inc/size-budgets.json) tighten `drag` from 27,750 to 16,950 B and lightweight Reorder from 14,400 to 12,050 B. The combined prototype exceeds three previous limits. The proposed limits for all vanilla exports rise by 300 B, and for all React exports by 350 B each for initial and total. The existing package-level limits are unchanged. The [expanded harness](../dev/inc/size-scenarios.mjs) covers 72 scenarios, including real dynamic imports. Its async fixtures use a slightly different entry from the original in-memory probes, changing the baselines by 1–3 B.

The [split esbuild tests](../packages/motion/src/__tests__/one-file-bundle.test.ts) cover the existing `motion/react-sync` workaround. With splitting enabled, the rebuilt `useInView` entry measured 36.34 KiB from `motion/react` and 0.63 KiB from `motion/react-sync`. The shared chunk from the default entry remains.

The [optional animateView patch](animate-view-microtask.patch) uses one queued microtask. On the original checkout it saved 470 B alone and 2 B alongside `animate`. All four existing queue tests passed on a separate build. It bypasses the shared read/render order, so it stays out of the combined prototype.

### Verification

- `yarn test` passed 3,036 Jest tests and all package type checks. Ten tests were skipped.
- Playwright passed 274 focused cases across Chromium, WebKit and React 19. The Chromium-only touch case skipped WebKit. Coverage included drag, layout, independent transforms, shared playback, spring retargeting, async features and Reorder. The final run used fresh Vite ports because the existing server on port 8000 served a stale module.
- Cypress passed ten cases on each of React 18 and 19, including the [new async controls test](../packages/framer-motion/cypress/integration/lazy-motion-controls.ts).
- `yarn measure` passed all 13 package limits. `node dev/inc/size-scenarios.mjs --check` passed 90 size limits across 72 scenarios and all dependency checks with the proposed budget changes.

## Original isolated probes

| Rank | Change and measured case | Initial bytes before → after | Saved | Effort / risk | Confidence |
| --- | --- | ---: | ---: | --- | --- |
| 1 | Isolate shared state for async `m + LazyMotion + domAnimation` | 13,275 → 6,900 | 6,375 | S–M / low | High |
| 2 | Use the existing combiner in `Reorder.Item`, tested with `Reorder(m)+LazyMotion` | 14,218 → 11,910 | 2,308 | S / low | High |
| 3 | Let the loaded feature supply the engine for async `LazyMotion + useAnimationControls` | 28,448 → 13,514 | 14,934 | M / medium | Medium |
| 4 | Keep transform composition out of standalone `animateLayout` | 36,319 → 32,308 | 4,011 | M–L / medium | Medium |
| 5 | Use a numeric tween for standalone `useFollowValue` | 8,297 → 5,950 | 2,347 | M / medium | Medium |
| 6 | Investigate a numeric release driver for standalone `drag` | 27,579 → 16,339 | 11,240 | L / high | Medium |

S means hours, M roughly a day, L multiple days including tests. The table uses Rollup and Terser. After sizes come from in-memory dependency changes. They measure the opportunity before runtime compatibility work. The isolated probes preceded the source changes and browser checks above.

### 1. Separate shared state from the code loaded by LazyMotion

The [feature definitions](../packages/framer-motion/src/motion/features/definitions.ts#L49) read and write a registry in [VisualElement.ts](../packages/motion-dom/src/render/VisualElement.ts#L58). When a later import uses the class, Rollup puts the shared module in the initial chunk. That makes the renderer, value code and color parsing eager. Separating the registry and both accessors cut the initial load to **8,251 B**. Preserve one live binding for [updateFeatures](../packages/motion-dom/src/render/VisualElement.ts#L631) and keep the [public exports](../packages/motion-dom/src/index.ts#L215) intact.

The [style renderer](../packages/motion-dom/src/effects/style/index.ts#L1) also needs [`transformGroups` and `repaintHook`](../packages/motion-dom/src/animation/waapi/transforms/groups.ts#L38). Giving those two objects a small shared module keeps the layer scheduler out of the initial chunk. Both changes together removed `hsla(` and `requestAnimationFrame` from the initial fixture.

| Async feature | Initial before → after | Total before → after |
| --- | ---: | ---: |
| `domAnimation` | 13,275 → 6,900 | 34,833 → 34,318 |
| `domMax` | 13,420 → 6,955 | 51,120 → 50,699 |

[LazyMotion requests features on mount](../packages/framer-motion/src/components/LazyMotion/index.tsx#L59). Most of the gain is deferral. A separate fixture rendering `<LazyMotion features={load}><m.div animate={{ scale: 2 }} /></LazyMotion>` went from 13,284 to 6,911 B initially. The standard `motion.div` stayed at 34,393 B initially. Static `m + LazyMotion + domAnimation` grew by 1 B.

### 2. Avoid range interpolation for Reorder's z-index

[`Reorder.Item`](../packages/framer-motion/src/components/Reorder/Item.tsx#L116) only checks whether either axis is nonzero. [`useTransform`](../packages/framer-motion/src/value/use-transform.ts#L205) also supports ranges, which keeps the color and complex-value mixers. The probe used [`useCombineMotionValues`](../packages/framer-motion/src/value/use-combine-values.ts#L7) directly with both axes as subscriptions and returned `1` or `"unset"`. The existing [list transform](../packages/framer-motion/src/value/use-transform.ts#L257) already uses that hook.

The lightweight scenario saved 2,308 B in Rollup and 2,725 B in single-file esbuild. With an actual dynamic `domMax` import it saved 1,399 B initially and 183 B overall. Full `Reorder` saved 257 B initially because other imports still use the mixer. Verify both axes, supplied motion values and the return to zero.

### 3. Defer the engine used by legacy controls

[`animation-controls.ts`](../packages/framer-motion/src/animation/hooks/animation-controls.ts#L1) imports `animateVisualElement` and `setTarget` before any component subscribes. [AnimationFeature](../packages/framer-motion/src/motion/features/animation/index.ts#L18) creates the [animation state](../packages/motion-dom/src/render/utils/animation-state.ts#L73) before subscribing. The probe exposed both operations through that state.

- With async `domAnimation`, controls alone saved 14,934 B initially and **increased total size by 406 B**.
- Combining this with both changes in finding 1 gave **28,448 → 7,155 B** initially and 34,685 → 34,589 B overall. The combined initial saving is 21,293 B.
- The isolated hook fell from 20,106 to 470 B. Static `domAnimation` with the hook grew by 17 B. `motion.div` with the hook grew by 20 B initially.

Check [manual subscribers](../packages/motion-dom/src/node/types.ts#L80), custom renderers and variant children without animation state. Preserve the timing of `set`, transition overrides, stop behavior and completion promises. Test these before relying on the estimate.

### 4. Pass transform composition only to property animations

[Layout progress](../packages/motion-dom/src/projection/node/create-projection-node.ts#L2388) and [single values](../packages/motion-dom/src/animation/animate/single-value.ts#L23) use an empty property name, which cannot pass the [transform grouping check](../packages/motion-dom/src/animation/waapi/transforms/TransformAnimation.ts#L292). [JSAnimation](../packages/motion-dom/src/animation/JSAnimation.ts#L42) also creates a track without setting `isTransform`. Both [MultiValueAnimation](../packages/motion-dom/src/animation/MultiValueAnimation.ts#L25) and [startValueAnimation](../packages/motion-dom/src/animation/animate/multi-value.ts#L438) import grouping code directly.

The probe supplied `canGroupValue`, `canAccelerateTransform` and `joinGroup` from property-aware callers. It retained playback and compositor layer accounting. Standalone `animateValue` saved 4,452 B and `animateSingleValue` saved 4,402 B. Full `animate` grew by 8 B, `motion.div` by 88 B initially, and `animateLayout + animate` by 36 B. Check shared clocks, transform handoff, scrubbing and native timelines. Recheck this boundary with the newer grouped WAAPI code before implementation.

### 5. Keep the generic color mixer out of followers

[`follow`](../packages/motion-dom/src/value/utils/follow.ts#L72) passes two numbers to its generator and restores the unit on output. [`attachFollow`](../packages/motion-dom/src/value/follow-value.ts#L84) resolves tween names through the [generic generator map](../packages/motion-dom/src/animation/utils/replace-transition-type.ts#L6), which keeps the [full mixer](../packages/motion-dom/src/animation/generators/keyframes.ts#L92).

A two-number tween retained easing, offsets, global mixing and the other generator choices. Standalone `followValue` saved 2,353 B. `useFollowValue + useScroll` saved 2,286 B. Adding `useTransform` reduced the saving to 202 B, and `motion.div + useFollowValue` grew by 199 B. Check retargeting, custom generators, units, zero duration and easing arrays. Share the numerical interpolation logic where possible.

### 6. Investigate a smaller inertia path for vanilla drag

[Drag release](../packages/motion-dom/src/gestures/drag/VisualElementDragControls.ts#L569) starts [general property animation](../packages/motion-dom/src/animation/interfaces/motion-value.ts#L20) even though [inertia cannot be accelerated](../packages/motion-dom/src/animation/waapi/supports/waapi.ts#L43). Substituting a minimal [FollowAnimation](../packages/motion-dom/src/animation/FollowAnimation.ts#L24) adapter with the existing inertia generator estimates the opportunity. **Treat 11,240 B as an optimistic estimate.** The adapter doesn't establish parity for interruptions, snap, constraints, externally supplied values, skip settings or callbacks.

A global switch grew `drag + animate` by 540 B and `m + LazyMotion + domDrag` by 530 B. Evaluate a vanilla-only path after the transform split and remeasure both. The engines overlap.

## Existing entry points and a gap in CI

With **esbuild 0.25.12, ESM splitting enabled**, a hook-only entry imported a 36,516 B shared chunk containing drag, projection and animation code. The [React entry](../packages/motion/src/react.ts#L19) reaches the [async layout and drag loaders](../packages/framer-motion/src/render/components/motion-async/loaders.ts#L16). The esbuild output included a static import of that chunk even for `useMotionValueEvent`. Switching a hook-only build to [`motion/react-sync`](../packages/motion/src/react-sync.ts#L10) avoided the async entry. This is a measured workaround with high confidence and low effort. Check the whole import graph for other paths to `motion/react`.

| esbuild split, initial gzip B | `motion/react` | `motion/react-sync` |
| --- | ---: | ---: |
| `useMotionValueEvent` | 36,663 | 124 |
| `useInView` | 37,183 | 641 |
| `AnimatePresence` | 40,247 | 4,124 |
| `motion.div` | 53,088 | 51,682 |

Keep the default entry for Rollup apps that want on-demand layout and drag. Its `motion.div` first load was 34,393 B compared with 49,237 B for sync. Rollup's `useInView` was 620 B either way. In single-file esbuild, `motion.div` saved 4,440 B with sync.

For native style animations that fit the smaller API, [`motion/mini`](../packages/framer-motion/src/dom-mini.ts#L1) measured 3,173 B for `animate`, compared with 28,881 B for full `animate`. Full [`animate` returns an editable Timeline](../packages/framer-motion/src/animation/animate/index.ts#L181), even for one subject. Removing timeline support would change the API.

**Lower priority.** Replacing [`animateView`'s scheduled render](../packages/motion-dom/src/view/queue.ts#L65) with one deduplicated microtask saved 466 B standalone and added 2 B alongside `animate`. The [shared batcher](../packages/motion-dom/src/frameloop/batcher.ts#L64) orders renders relative to reads. I would keep that ordering given the modest saving.

**Coverage at the time of the audit.** [The existing scenarios](../dev/inc/size-scenarios.mjs#L71) measure static feature imports and isolated components. [esbuild runs without splitting](../dev/inc/size-scenarios.mjs#L281). Add actual async feature modules with initial and total budgets, a split esbuild hook case, and standalone plus mixed cases for the APIs above. The [first-load tests](../packages/motion/src/__tests__/first-load-chunk.test.ts#L27) already walk static imports. The [one-file tests](../packages/motion/src/__tests__/one-file-bundle.test.ts#L19) cover a different build mode.

## Measurement and reproduction

The local checkout was 62 commits behind the local `origin/main` ref. I compared the built ESM source maps to the checkout and regenerated the `motion-dom` and `framer-motion` ESM modules in memory with matching code. As a cross-check, substituting the changed TypeScript from the local `origin/main` snapshot (`8ef324bf8`) gave 13,382 → 6,969 B for finding 1, 14,304 → 11,996 B for finding 2 and 37,884 → 641 B for esbuild split `useInView`. The main table uses the checkout throughout.

Node 24.22.1, Rollup 4.59.0 with Terser, production ESM, React and React DOM external, default Node gzip per chunk. All 57 checked-in scenarios and nine leak checks passed. Scope was browser JS delivered by the core Motion and React entry points. Excluded npm tarball size, CJS/UMD, framework-specific bundlers, Remix, Three, vGPU and runtime performance.

Run these commands from the repo root to measure the current working tree and reproduce the esbuild comparison.

```sh
yarn build --filter=motion...
node dev/inc/size-scenarios.mjs --check
node dev/inc/split-check.mjs 'export { useInView } from "motion/react"' --detail
node dev/inc/split-check.mjs 'export { useInView } from "motion/react-sync"'
```

<details>
<summary>Reproduce the async LazyMotion baselines or measure a future build</summary>

This virtual feature module exports just the requested feature. The last two columns are initial and total gzip bytes. The command writes no output files.

```sh
node <<'NODE'
import { rollup } from "rollup"
import resolve from "@rollup/plugin-node-resolve"
import replace from "@rollup/plugin-replace"
import terser from "@rollup/plugin-terser"
import { gzipSync } from "node:zlib"

const minify = terser({ output: { comments: false } })
for (const [names, bundle] of [
    ["m,LazyMotion", "domAnimation"],
    ["m,LazyMotion", "domMax"],
    ["useAnimationControls,m,LazyMotion", "domAnimation"],
]) {
    const entry = `export { ${names} } from "motion/react"
        export const load = () => import("features").then(m => m.default)`
    const features = `export { ${bundle} as default } from "motion/react"`
    const build = await rollup({
        input: "\0entry",
        external: ["react", "react-dom", "react/jsx-runtime", "react-dom/client"],
        onwarn(w, warn) { if (w.code !== "MODULE_LEVEL_DIRECTIVE") warn(w) },
        plugins: [
            {
                name: "fixtures",
                resolveId: id => ["\0entry", "features"].includes(id) ? id : null,
                load: id => id === "\0entry" ? entry : id === "features" ? features : null,
            },
            resolve({ rootDir: process.cwd() }),
            replace({ "process.env.NODE_ENV": '"production"', preventAssignment: false }),
            minify,
        ],
    })
    const { output } = await build.generate({ format: "es", dir: "out" })
    await build.close()
    const first = new Set()
    function walk(chunk) {
        if (!chunk || first.has(chunk)) return
        first.add(chunk)
        for (const name of chunk.imports) walk(output.find(c => c.fileName === name))
    }
    walk(output.find(c => c.isEntry))
    const size = chunks => [...chunks].reduce((n, c) => n + gzipSync(c.code).length, 0)
    console.log(names, bundle, size(first), size(output))
}
NODE
```

</details>
