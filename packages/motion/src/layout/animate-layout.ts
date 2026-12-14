import type { GroupAnimation } from "../animation/GroupAnimation"
import type {
    AnimationOptions as Transition,
    AnimationPlaybackControls,
} from "../animation/types"
import { addToScope, getActiveScope } from "../scope/current"
import { ElementOrSelector, resolveElements } from "../utils/resolve-elements"
import type { LayoutClock } from "./node"
import { queueLayoutJob } from "./snapshots"

export type LayoutUpdate = () => void | Promise<void>

export interface AnimateLayoutArgs {
    scope: ElementOrSelector | Document
    updateDom: LayoutUpdate
    defaultOptions: Transition
}

/**
 * Normalises the `animateLayout()` overloads: `(updateDom, options?)` and
 * `(scope, updateDom, options?)`. The default scope is the active
 * `scopeMotion()` root, or the document; the scope's transition is the
 * default that `options` merges over.
 */
export const parseAnimateLayoutArgs = (
    a: ElementOrSelector | LayoutUpdate,
    b?: LayoutUpdate | Transition,
    c?: Transition
): AnimateLayoutArgs => {
    const scope: any = getActiveScope()
    const hasScope = typeof a !== "function"
    return {
        scope: hasScope ? a : scope?.root ?? globalThis.document,
        updateDom: (hasScope ? b : a) as LayoutUpdate,
        defaultOptions: {
            ...scope?.transition,
            ...((hasScope ? c : b) as Transition),
        },
    }
}

/**
 * A layout animation: created by `animateLayout()`, it snapshots the
 * tracked elements (`data-layout`, `data-layout-id`) of its scope at the
 * end of the task, runs `updateDom`, then animates every element from its
 * old box to its new one. Awaiting it gives the animation's controls.
 */
export class LayoutAnimationBuilder<_T = any>
    implements PromiseLike<AnimationPlaybackControls>
{
    scope: any
    roots_: Array<Element | Document>
    updateDom: LayoutUpdate
    defaultOptions?: Transition
    shared_: Record<string, Transition> = {}
    clocks_ = new Set<LayoutClock>()
    controls_?: GroupAnimation
    cancelled_?: boolean
    promise_: Promise<GroupAnimation>
    done_!: (controls: GroupAnimation, error?: unknown) => void

    constructor(
        scope: any,
        updateDom: LayoutUpdate,
        defaultOptions?: Transition
    ) {
        this.scope = scope
        this.roots_ = resolveElements(scope, (getActiveScope() as any)?.root)
        this.updateDom = updateDom
        this.defaultOptions = defaultOptions
        this.promise_ = new Promise((resolve, reject) => {
            this.done_ = (controls, error) => {
                this.controls_ = controls
                this.cancelled_ && controls.cancel()
                error ? reject(error) : resolve(controls)
            }
        })
        addToScope(() => {
            this.cancelled_ = true
            this.controls_?.cancel()
        })
        queueLayoutJob(this)
    }

    /**
     * Animates the elements with `data-layout-id="<layoutId>"` with
     * `transition`.
     */
    shared(layoutId: string, transition: Transition) {
        this.shared_[layoutId] = transition
        return this
    }

    then<A = AnimationPlaybackControls, B = never>(
        onResolve?:
            | ((controls: AnimationPlaybackControls) => A | PromiseLike<A>)
            | null,
        onReject?: ((reason: any) => B | PromiseLike<B>) | null
    ): Promise<A | B> {
        return this.promise_.then(onResolve, onReject)
    }
}

/**
 * Animates the layout change that `updateDom` makes to the tracked
 * elements of `scope` (default: the document).
 */
export function animateLayout(
    a: ElementOrSelector | LayoutUpdate,
    b?: LayoutUpdate | Transition,
    c?: Transition
): LayoutAnimationBuilder {
    const { scope, updateDom, defaultOptions } = parseAnimateLayoutArgs(a, b, c)
    return new LayoutAnimationBuilder(scope, updateDom, defaultOptions)
}
