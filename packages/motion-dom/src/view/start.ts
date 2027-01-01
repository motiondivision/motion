import { secondsToMilliseconds, warnOnce } from "motion-utils"
import { GroupAnimation } from "../animation/GroupAnimation"
import { NativeAnimation } from "../animation/NativeAnimation"
import { NativeAnimationWrapper } from "../animation/NativeAnimationWrapper"
import { AnimationPlaybackControls } from "../animation/types"
import { getValueTransition } from "../animation/utils/get-value-transition"
import { mapEasingToNativeEasing } from "../animation/waapi/easing/map-easing"
import { applyGeneratorOptions } from "../animation/waapi/utils/apply-generator"
import { cornerRadiusProps } from "../utils/border-radius"
import { ElementOrSelector, resolveElements } from "../utils/resolve-elements"
import type { ViewTransitionBuilder } from "./index"
import type {
    ViewTransitionTarget,
    ViewTransitionTargetDefinition,
} from "./types"
import {
    assignViewTransitionNames,
    releaseViewTransitionStyles,
    WrittenStyles,
} from "./utils/assign-names"
import { getViewAnimationLayerInfo } from "./utils/get-layer-info"
import { getViewAnimations } from "./utils/get-view-animations"

/**
 * What a ViewTransitionBuilder knows about one of its subjects.
 */
export interface ViewTransitionSubject extends ViewTransitionTarget {
    /**
     * `true` forces the crop (clip + `object-fit: cover` + animated corner
     * radii) on, `false` forces it off. By default only a genuine morph (a
     * layer present in both snapshots) whose aspect ratio changes is cropped,
     * so a fade-only enter/exit isn't clipped to nothing.
     */
    crop?: boolean
    /**
     * A different new-snapshot target (the second `.add()` argument), so two
     * distinct elements share one name and morph into each other - a
     * shared-element transition.
     */
    pair?: ViewTransitionTargetDefinition
    /**
     * A `view-transition-class` for the subject's elements, so authors can
     * target the generated layers from CSS by class rather than the opaque
     * generated name.
     */
    className?: string
    /**
     * The `view-transition-group` of the subject's elements. `contain` (the
     * default) nests each layer under its DOM-ancestor layer, so an ancestor's
     * clip/transform/opacity reach it through the transition. `none` keeps it
     * flat, so it animates independently and escapes them (e.g. an element
     * that lifts out of a card and flies across).
     */
    group?: "contain" | "none"
}

type Phase = "old" | "new"

/**
 * What we know about a generated layer, stored by its `view-transition-name`.
 */
interface Layer {
    /**
     * The definitions of every subject that resolved to this layer.
     */
    subject: ViewTransitionSubject
    /**
     * The layer's stagger position (index and total) within its subject, per
     * snapshot. Keeping one for each snapshot makes stagger correct when
     * `update()` replaces the matched elements. A layer that's absent from a
     * snapshot (e.g. an exited element in the new one) has none.
     */
    old?: [index: number, total: number]
    new?: [index: number, total: number]
    /**
     * The aspect ratio and corner radii of the layer's element, per snapshot.
     */
    aspect: { [phase: string]: number }
    radii: { [phase: string]: Record<string, string> }
    isCropped?: boolean
    /**
     * The views that we create animations for, rather than retime the browser's.
     * The value is whether we animate the view's opacity.
     */
    animated: { old?: boolean; new?: boolean }
}

/**
 * Whether a computed border-radius is square (every component zero). Splitting
 * on whitespace handles two-value/elliptical radii like "0px 20px" - a leading
 * `parseFloat` alone would misread the non-zero vertical radius as square.
 */
const isSquareRadius = (radius: string) =>
    radius.split(" ").every((value) => parseFloat(value) === 0)

const targetNames = ["layout", "enter", "exit", "new", "old"] as const

/**
 * The `ViewTransitionTarget` buckets driving each generated layer type, in
 * priority order. The new view is driven by `new`/`enter`, the old by
 * `old`/`exit`. `group-children`/`image-pair` have no bucket; they follow the
 * default layout timing.
 */
const typeBuckets: Record<string, (typeof targetNames)[number][]> = {
    group: ["layout"],
    new: ["new", "enter"],
    old: ["old", "exit"],
}

/**
 * Default "absent" origin for a single-value keyframe, by pseudo type, so e.g.
 * `enter({ scale: 1 })` grows in from 0.85 and `exit({ opacity: 0 })` fades
 * from 1. `enter` prefers the matching `exit` value over these (see below).
 */
const ORIGIN_DEFAULTS: Record<Phase, Record<string, number>> = {
    new: { opacity: 0, scale: 0.85 },
    old: { opacity: 1, scale: 1 },
}

/**
 * How much two box aspect ratios must differ before a morph is treated as
 * aspect-changing (and so worth cropping). Matches the projection engine's
 * `preserve-aspect` threshold, so small layout jitter doesn't trigger a crop.
 */
const ASPECT_TOLERANCE = 0.2

/**
 * Removes the names and styles of the transition that last wrote them.
 */
let releaseActive: VoidFunction | undefined

const layerSelector = (type: string, name: string) =>
    `::view-transition-${type}(${name})`

/**
 * Async, so that a throwing/rejecting update, or a transition that can't
 * start, rejects rather than leaving the queue unsettled.
 */
export async function startViewAnimation({
    update,
    subjects,
    options: defaultOptions,
}: ViewTransitionBuilder): Promise<GroupAnimation> {
    if (!document.startViewTransition) {
        await update()
        return new GroupAnimation([])
    }

    const nameRegistry = new Map<Element, string>()
    const written: WrittenStyles = []
    /**
     * The names of nested parents that clip in the live layout, so their
     * `::view-transition-group-children` is clipped through the transition -
     * not just once the live DOM takes back over.
     */
    const clipChildren = new Set<string>()
    const layers = new Map<string, Layer>()
    /**
     * Names allocated for a paired subject in the old snapshot, replayed onto
     * its new-snapshot target so both ends share a layer and morph.
     */
    const pairNames = new Map<ViewTransitionTargetDefinition, string[]>()
    /**
     * The old-snapshot elements of each paired subject, whose names are
     * transferred to the new end.
     */
    const pairFrom = new Map<ViewTransitionTargetDefinition, Element[]>()

    /**
     * Resolve any selector/Element targets to layer names, assigning a
     * `view-transition-name` to each element as we go, and measure them. We run
     * this before the update (so the elements are captured in the old snapshot)
     * and again after it (for the new snapshot). An element present in both
     * keeps the same name and animates as a single `group` layer.
     */
    const resolveLayers = (phase: Phase) => {
        subjects.forEach((subject, definition) => {
            const { pair, className, group = "contain" } = subject
            let names = [definition as string]

            // The root names itself, and isn't an element that we style.
            if (definition !== "root") {
                const oldNames = pairNames.get(definition)

                /**
                 * Transfer the name(s) of a paired morph off the old elements
                 * before the new elements inherit them. An old element that
                 * survives into the new snapshot (e.g. hidden with
                 * `visibility: hidden` rather than removed) would otherwise
                 * keep the name and collide - "duplicate
                 * view-transition-name". It leaves the registry too, so the
                 * new end alone supplies this name's `new` measurements.
                 */
                if (oldNames) {
                    pairFrom.get(definition)!.forEach((element) => {
                        ;(element as HTMLElement).style?.removeProperty(
                            "view-transition-name"
                        )
                        nameRegistry.delete(element)
                    })
                } else if (pair !== undefined) {
                    pairFrom.set(
                        definition,
                        resolveElements(definition as ElementOrSelector)
                    )
                }

                names = assignViewTransitionNames(
                    (oldNames ? pair : definition) as ElementOrSelector,
                    nameRegistry,
                    written,
                    oldNames,
                    className,
                    group,
                    clipChildren
                )

                if (pair !== undefined) pairNames.set(definition, names)
            }

            names.forEach((name, index) => {
                let layer = layers.get(name)
                if (!layer) {
                    layer = { subject: {}, aspect: {}, radii: {}, animated: {} }
                    layers.set(name, layer)
                }

                /**
                 * If two subjects resolve to the same element, merge their
                 * definitions so neither subject's animations are dropped.
                 */
                Object.assign(layer.subject, subject)
                layer[phase] = [index, names.length]
            })
        })

        /**
         * The aspect ratio tells whether a morph is worth cropping. The radii
         * let a cropped morph's group clip animate each corner from the old
         * element's radius to the new element's, keeping it rounded where
         * `overflow: clip` would otherwise square the corners.
         *
         * We never flatten the source for capture (a snapshot is a paint of the
         * live DOM, so squaring an element just for its capture would flash one
         * real square frame). For an aspect-changing morph `object-fit: cover`
         * crops each snapshot's own baked corners off-screen mid-morph, so the
         * animated clip is the only visible corner; a near-same-aspect forced
         * crop (`.crop(true)`) can't hide the outgoing snapshot's silhouette,
         * but the endpoints coincide.
         */
        nameRegistry.forEach((name, element) => {
            const { width, height } = element.getBoundingClientRect()
            const { aspect, radii } = layers.get(name)!
            if (height) {
                const style = getComputedStyle(element)
                aspect[phase] = width / height
                radii[phase] = {}
                for (const corner of cornerRadiusProps) {
                    radii[phase][corner] = style[corner]
                }
            }
        })
    }

    /**
     * Merge default and per-layer/value transition options, resolve any
     * stagger/delay function against this element's position, and convert to
     * milliseconds.
     */
    const resolveTransition = (
        options: any,
        name: string,
        position: [index: number, total: number]
    ) => {
        const transition = mergeTransition(
            getValueTransition(defaultOptions, name),
            getValueTransition(options, name)
        )

        if (typeof transition.delay === "function") {
            transition.delay = transition.delay(...position)
        }
        transition.duration &&= secondsToMilliseconds(transition.duration)
        transition.delay &&= secondsToMilliseconds(transition.delay)

        return transition
    }

    /**
     * Resolve the timing of a generated layer to plain WAAPI values: native ms
     * `delay`/`duration` and a baked `ease`. The single source of group timing,
     * shared by the generated groups and the crop corner radii, so the rounded
     * clip animates on exactly the box's timing. It returns no generator `type`
     * (the WAAPI-only `NativeAnimation` rejects a string type) nor
     * `repeat`/`times` (which `updateTiming` ignores), so none of them can leak
     * into the radius animation and desync it.
     */
    const resolveTiming = (layer: Layer | undefined, type: string) => {
        // The first bucket that's defined times the layer.
        const bucket = typeBuckets[type]?.find((key) => layer?.subject[key])
        const transition = resolveTransition(
            bucket ? layer!.subject[bucket]!.options : {},
            type === "group" ? "layout" : "",
            // Only old and new belong to one snapshot. The rest span both.
            (type === "old" || type === "new"
                ? layer?.[type]
                : layer?.new || layer?.old) || [0, 1]
        )
        // Generators replace the visual duration with their full settle time.
        const { visualDuration } = transition
        const { delay = 0, duration, ease } = applyGeneratorOptions(transition)

        return { delay, duration, ease, visualDuration }
    }

    const style = document.createElement("style")
    style.id = "motion-view"

    /**
     * Write the persistent view-transition CSS: suppress root capture when the
     * root has no animations of its own; force linear timing (baked into the
     * keyframes, so we can retime later via updateTiming); and clip +
     * object-fit: cover every cropped morph (the UA default overflows on
     * aspect-ratio change).
     */
    const writeCSS = () => {
        const root = subjects.get("root")
        const views = (name: string) =>
            `${layerSelector("old", name)},${layerSelector("new", name)}`

        let css = targetNames.some((key) => root?.[key])
            ? ""
            : ":root{view-transition-name:none}"

        css += `${layerSelector("group", "*")},${views(
            "*"
        )}{animation-timing-function:linear !important}`

        layers.forEach(({ isCropped }, name) => {
            if (isCropped) {
                css += `${layerSelector("group", name)}{overflow:clip}${views(
                    name
                )}{width:100%;height:100%;object-fit:cover}`
            }
        })

        /**
         * Clip the nested children of any layer that clips in the live layout,
         * so a wrapper crops its child for the whole morph (mirroring the DOM)
         * rather than only at the live-DOM handoff. No-op on browsers without
         * nested view-transition groups.
         */
        clipChildren.forEach((name) => {
            css += `${layerSelector("group-children", name)}{overflow:clip}`
        })

        style.textContent = css
        document.head.appendChild(style)
    }

    const cleanup = () => {
        if (releaseActive !== cleanup) return
        releaseActive = undefined
        releaseViewTransitionStyles(written)
        style.remove()
    }

    /**
     * A transition only settles after the one that replaces it has started,
     * even if its animations are finished. So release it here, before we write
     * to the same elements. Its own cleanup is then a no-op, as it would
     * remove what we wrote.
     */
    releaseActive?.()
    releaseActive = cleanup

    let transition: ViewTransition
    try {
        resolveLayers("old")
        writeCSS()
        transition = document.startViewTransition(async () => {
            await update()

            // Replaced while the update was pending, so there's nothing to capture.
            if (releaseActive !== cleanup) return

            /**
             * Re-resolve so elements created by the update are named for the
             * new snapshot, then measure them.
             */
            resolveLayers("new")

            /**
             * With both snapshots measured, settle which layers crop. The
             * default crops only a morph whose aspect ratio *changes* between
             * snapshots - the one case where `object-fit: cover` does real
             * work. A same-aspect morph or a fade-only layer is left uncropped:
             * its corners scale naturally (no flash from squaring, no
             * `overflow: clip` eating its shadow) and a backdrop can't be
             * clipped to nothing. An explicit `.crop(true | false)` wins.
             */
            layers.forEach((layer, name) => {
                layer.isCropped =
                    name !== "root" &&
                    (layer.subject.crop ??
                        Math.abs(layer.aspect.old - layer.aspect.new) >
                            ASPECT_TOLERANCE)
            })
            writeCSS()
        })
    } catch (error) {
        /**
         * The prelude writes inline names before the transition exists. If it
         * throws (e.g. startViewTransition rejects in a bad UA state), release
         * them so we don't leak DOM state.
         */
        cleanup()
        throw error
    }

    transition.finished.finally(cleanup)

    try {
        await transition.ready
        const generatedViewAnimations = getViewAnimations()
        const animations: AnimationPlaybackControls[] = []
        const animate = (
            type: string,
            layerName: string,
            name: string,
            keyframes: any,
            options: any
        ) =>
            animations.push(
                new NativeAnimation({
                    ...options,
                    element: document.documentElement,
                    name,
                    pseudoElement: layerSelector(type, layerName),
                    keyframes,
                })
            )

        /**
         * Create animations for each of our explicitly-defined subjects.
         */
        layers.forEach((layer, name) => {
            const { subject, animated } = layer

            for (const key of targetNames) {
                const target = subject[key]
                // `layout` only times the browser's own group animation.
                if (!target || key === "layout") continue

                const type = key === "new" || key === "enter" ? "new" : "old"
                const position = layer[type]
                // Skip a layer absent from its snapshot.
                if (!position) continue

                /**
                 * Presence: `enter` only fires for a pure newcomer (a new view
                 * with no old), `exit` only for a pure leaver. A survivor
                 * (both) gets neither - it just morphs.
                 */
                const isOnlyView = !(layer.old && layer.new)
                const gatedKey = type === "new" ? "enter" : "exit"
                if (key === gatedKey && !isOnlyView) continue

                const gatedKeyframes: any = subject[gatedKey]?.keyframes

                for (let [valueName, valueKeyframes] of Object.entries(
                    target.keyframes
                )) {
                    // Skip only missing values - `0` (e.g. opacity: 0)
                    // is valid and must reach the from-value inference.
                    if (valueKeyframes == null) continue

                    /**
                     * The view path hands keyframes straight to WAAPI,
                     * so Motion's `x`/`y` shorthands (compiled to
                     * `transform` only via the value pipeline) have no
                     * effect. Warn and skip - use `transform`/`translate`.
                     */
                    if (valueName === "x" || valueName === "y") {
                        warnOnce(
                            false,
                            `animateView() animates view-transition layers with CSS properties; the "${valueName}" shorthand has no effect - use transform, e.g. { transform: "translateX(40px)" }.`
                        )
                        continue
                    }

                    /**
                     * enter/exit win over new/old on a shared property -
                     * skip it here when the gated bucket also defines it.
                     */
                    if (
                        key === type &&
                        isOnlyView &&
                        gatedKeyframes?.[valueName] != null
                    ) {
                        continue
                    }

                    /**
                     * Infer an origin for a single-value keyframe. An
                     * `enter` mirrors the matching `exit` value (a
                     * defined exit reverses into the enter for free);
                     * otherwise the per-type default (opacity 0/1, scale
                     * 0.85). No default -> left as-is (animates from the
                     * live value).
                     *
                     * `new`/`old` fire for survivors too, where only the
                     * opacity crossfade default applies - a transform
                     * default like scale 0.85 would pop a persisting
                     * element, so gate it on the layer actually
                     * entering/leaving.
                     */
                    if (!Array.isArray(valueKeyframes)) {
                        const exitValue =
                            key === "enter"
                                ? (subject.exit?.keyframes as any)?.[valueName]
                                : undefined
                        const from =
                            (Array.isArray(exitValue)
                                ? exitValue[exitValue.length - 1]
                                : exitValue) ??
                            (valueName === "opacity" || isOnlyView
                                ? ORIGIN_DEFAULTS[type][valueName]
                                : undefined)
                        if (from !== undefined) {
                            valueKeyframes = [from, valueKeyframes as any]
                        }
                    }

                    animate(
                        type,
                        name,
                        valueName,
                        valueKeyframes,
                        resolveTransition(target.options, valueName, position)
                    )
                    animated[type] ||= valueName === "opacity"
                }
            }
        })

        /**
         * Handle browser generated animations
         */
        for (const animation of generatedViewAnimations) {
            if (animation.playState === "finished") continue

            const effect = animation.effect as KeyframeEffect
            const info = getViewAnimationLayerInfo(effect.pseudoElement!)
            if (!info) continue

            const { type } = info
            const layer = layers.get(info.layer)
            const animated = layer?.animated ?? {}
            const isView = type === "old" || type === "new"

            /**
             * We built our own animation for this view, so drop the
             * browser-generated fade we're replacing. The UA `plus-lighter`
             * blend is a *separate* generated animation on the same pseudo (it
             * sets `mix-blend-mode` in its keyframes): keep it *only* for a
             * true opacity crossfade - both sides fading - so a symmetric
             * crossfade composites without darkening, but a slide/transform
             * (where both layers stay opaque and overlap) doesn't flash bright
             * from the addition.
             */
            const isReplaced = isView && animated[type] !== undefined
            const isBlend =
                isReplaced &&
                animated.new &&
                animated.old &&
                effect.getKeyframes().some((keyframe) => keyframe.mixBlendMode)

            /**
             * The UA fades old out and new in as a *pair*. If the opposing half
             * was explicitly overridden with something other than an opacity
             * fade (a clip or transform reveal), this side's default opacity
             * fade has no partner - left to run it would dissolve what should
             * be a static backdrop (e.g. `.new({ clipPath })` should reveal over
             * a still old view, not fade the old out around the growing clip).
             * Drop it, and its `plus-lighter` sibling on the same pseudo, which
             * would otherwise flash bright where the two opaque layers overlap.
             */
            const isOrphan =
                isView && animated[type === "old" ? "new" : "old"] === false

            if (isReplaced ? !isBlend : isOrphan) {
                animation.cancel()
                continue
            }

            /**
             * Otherwise retime the browser-generated animation to Motion's
             * timing. This auto-enables the layout (group) morph for any
             * resolved/named target, and applies the default timing to old/new
             * layers we haven't explicitly overridden.
             */
            if (!isReplaced) {
                /**
                 * A survivor's old + new are the two halves of one
                 * `plus-lighter` crossfade. They must share identical timing
                 * (so their opacities stay mirrored and sum to 1 - else the
                 * additive blend flashes bright wherever both are partly
                 * visible) and fade linearly (the bounce belongs on the group's
                 * geometry, not the opacity). So time them as the group, rather
                 * than via their own - potentially staggered, or
                 * enter/exit-derived - old/new options.
                 */
                const isCrossfade = isView && layer?.old && layer.new

                // group + group-children both follow the layout timing so the
                // nesting container stays in sync with the morph.
                const { delay, duration, ease, visualDuration } = resolveTiming(
                    layer,
                    isCrossfade || type.startsWith("group") ? "group" : type
                )

                effect.updateTiming({
                    delay,
                    /**
                     * The crossfade resolves at the spring's *perceptual*
                     * (visual) duration - the geometry can keep bouncing, but
                     * the opacity shouldn't drag through the settle.
                     */
                    duration:
                        isCrossfade && visualDuration !== undefined
                            ? secondsToMilliseconds(visualDuration)
                            : duration,
                    easing: isCrossfade
                        ? "linear"
                        : (mapEasingToNativeEasing(ease, duration!) as string),
                })
            }

            animations.push(new NativeAnimationWrapper(animation))
        }

        /**
         * Round each cropped layer's clip. Its `::view-transition-group` has
         * `overflow: clip`, which would otherwise square the corners mid-morph;
         * animate each corner from the old element's radius to the new
         * element's so the crop stays rounded. Timed as the group (`layout`) so
         * the radius tracks the morphing box.
         */
        layers.forEach((layer, name) => {
            const { radii, isCropped } = layer
            const start = radii.old || radii.new
            if (!isCropped || !start) return

            const { visualDuration, ...timing } = resolveTiming(layer, "group")

            for (const corner of cornerRadiusProps) {
                const from = start[corner] || "0px"
                const to = radii.new?.[corner] || from
                // Nothing to round if the corner is square at both ends.
                if (isSquareRadius(from) && isSquareRadius(to)) continue
                animate("group", name, corner, [from, to], timing)
            }
        })

        return new GroupAnimation(animations)
    } catch {
        /**
         * `ready` rejects when the transition is skipped - no visual change, or
         * superseded by an interrupting transition. The DOM update still
         * applied, so settle with no animations rather than surfacing it as an
         * error to an awaiting caller. A genuine failure in `update()` rejects
         * `updateCallbackDone` (already settled by now), so propagate that
         * instead.
         */
        await transition.updateCallbackDone
        return new GroupAnimation([])
    }
}

/**
 * Merge a base transition (e.g. the default `options`) with a per-layer/value
 * override. An explicit `duration` on the override must win over an inherited
 * generator's own timing: a spring prefers `visualDuration`, and
 * `spring.applyToOptions` overwrites `duration` with the computed settle time -
 * so without this the override is silently discarded. Dropping the inherited
 * `type`/`visualDuration` makes the layer a plain tween of that duration, unless
 * it asked for its own generator `type`/`visualDuration`.
 */
function mergeTransition(base: any, override: any) {
    const merged = { ...base, ...override }

    if (override.duration !== undefined) {
        if (override.visualDuration === undefined) delete merged.visualDuration
        if (override.type === undefined) delete merged.type
    }

    return merged
}
