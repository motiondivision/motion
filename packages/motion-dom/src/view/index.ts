import { noop } from "motion-utils"
import type { GroupAnimation } from "../animation/GroupAnimation"
import { AnimationOptions, DOMKeyframesDefinition } from "../animation/types"
import { addBuilderToScope } from "../scope/active"
import { addToQueue } from "./queue"
import type { ViewTransitionSubject } from "./start"
import { ViewTransitionOptions, ViewTransitionTargetDefinition } from "./types"
import "./types.global"

// Re-export the public view-transition types so they flow out through
// motion-dom -> framer-motion -> motion alongside `animateView`.
export type * from "./types"

export class ViewTransitionBuilder {
    private currentSubject: ViewTransitionTargetDefinition = "root"

    subjects = new Map<ViewTransitionTargetDefinition, ViewTransitionSubject>()

    update: () => void | Promise<void>

    options: ViewTransitionOptions

    notifyReady: (value: GroupAnimation) => void = noop

    notifyReject: (error: unknown) => void = noop

    private readyPromise = new Promise<GroupAnimation>((resolve, reject) => {
        this.notifyReady = resolve
        this.notifyReject = reject
    })

    constructor(
        update: () => void | Promise<void>,
        options: ViewTransitionOptions = {}
    ) {
        this.update = update
        this.options = {
            interrupt: "wait",
            ...options,
        }
        // Avoid an unhandled rejection when a failed transition has no
        // `.then(_, reject)` handler attached (e.g. fire-and-forget).
        this.readyPromise.catch(noop)
        addToQueue(this)
    }

    /**
     * Target elements resolved from a selector or Element, each assigned a
     * `view-transition-name` automatically.
     *
     * Passing a second target pairs them: the first is resolved in the old
     * snapshot and the second in the new, sharing one name so two *different*
     * elements morph into each other (e.g. `.add(card, ".modal")`). Symmetric -
     * pass them the other way round to morph back.
     */
    add(
        subject: ViewTransitionTargetDefinition,
        newSubject?: ViewTransitionTargetDefinition
    ) {
        this.currentSubject = subject
        // Register the subject so it participates (and gets an automatic
        // layout/morph animation) even without an explicit enter/exit/layout.
        return this.set(newSubject === undefined ? {} : { pair: newSubject })
    }

    /**
     * Control this subject's crop (clip + `object-fit: cover` + animated
     * corners). By default a subject auto-crops only when it actually morphs -
     * present in both snapshots (a survivor, or an `.add(a, b)` pair). A
     * fade-only enter/exit has no second box to crop against, so it's left to
     * the browser default; in particular the `overflow: clip` a crop adds would
     * otherwise clip a mis-sized enter/exit layer to nothing.
     *
     * `.crop(false)` forces the crop off (e.g. a text morph, where
     * `object-fit: cover` clips glyphs as the box grows); `.crop(true)` forces
     * it on for a non-morph the default wouldn't otherwise crop.
     */
    crop(enabled = true) {
        return this.set({ crop: enabled })
    }

    /**
     * By default a subject's layer nests under its nearest DOM-ancestor layer
     * (`view-transition-group: contain`), so the ancestor's clip/transform/opacity
     * apply to it through the transition - mirroring how the DOM actually paints,
     * and letting a wrapper crop its child for the whole morph rather than only
     * once the live DOM takes back over. (Needs a browser that supports nested
     * view-transition groups; elsewhere it degrades to the flat default.)
     *
     * Call `.group(false)` to opt out: the layer stays flat and top-level, so it
     * animates independently and escapes an ancestor's clip - e.g. an element
     * that should lift out of a card and fly across, which nesting would clip.
     */
    group(enabled = true) {
        return this.set({ group: enabled ? "contain" : "none" })
    }

    /**
     * Tag this subject's generated layers with a `view-transition-class`, so
     * they can be targeted from CSS - `::view-transition-group(.name)`,
     * `::view-transition-old/new(.name)`, `::view-transition-image-pair(.name)`
     * - without the opaque generated `view-transition-name`. Because `.add()`
     * can match many elements, a shared class targets them all at once (and,
     * for a pair, both ends). The escape hatch for z-index / custom keyframes
     * on a morph layer.
     */
    class(name: string) {
        return this.set({ className: name })
    }

    /**
     * Set the transition for this subject's morph. The morph is enabled
     * automatically by `.add()`; this just customises its timing (duration,
     * easing, a `delay`/`stagger`, …). On the implicit `root` subject it also
     * opts the page into the transition (the root crossfade).
     */
    layout(options: AnimationOptions = {}) {
        return this.updateTarget("layout", {}, options)
    }

    enter(keyframes: DOMKeyframesDefinition, options?: AnimationOptions) {
        return this.updateTarget("enter", keyframes, options)
    }

    exit(keyframes: DOMKeyframesDefinition, options?: AnimationOptions) {
        return this.updateTarget("exit", keyframes, options)
    }

    /**
     * Animate the new view directly, whether the element is appearing or
     * persisting (unlike `.enter()`, which only fires for a pure newcomer).
     * Pair with `.old()` for a crossfade or slide-through.
     */
    new(keyframes: DOMKeyframesDefinition, options?: AnimationOptions) {
        return this.updateTarget("new", keyframes, options)
    }

    /**
     * Animate the old view directly, whether the element is leaving or
     * persisting (unlike `.exit()`, which only fires for a pure leaver).
     */
    old(keyframes: DOMKeyframesDefinition, options?: AnimationOptions) {
        return this.updateTarget("old", keyframes, options)
    }

    updateTarget(
        target: "enter" | "exit" | "layout" | "new" | "old",
        keyframes: DOMKeyframesDefinition,
        options: AnimationOptions = {}
    ) {
        return this.set({ [target]: { keyframes, options } })
    }

    private set(values: ViewTransitionSubject) {
        this.subjects.set(this.currentSubject, {
            ...this.subjects.get(this.currentSubject),
            ...values,
        })
        return this
    }

    then(resolve: () => void, reject?: () => void) {
        return this.readyPromise.then(resolve, reject)
    }
}

export function animateView(
    update: () => void | Promise<void>,
    options: ViewTransitionOptions = {}
) {
    const builder = new ViewTransitionBuilder(update, options)
    addBuilderToScope(builder)
    return builder
}
