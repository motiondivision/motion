import type { PoseLayout } from "./pose"

/**
 * Every layout that `pose()` made and hasn't stopped, so that
 * `animateLayout()` can animate them with the rest of the page.
 */
export const liveLayouts = new Set<PoseLayout>()

/**
 * What `animateLayout()` asks of a builder.
 */
export interface LayoutOwner {
    readonly scope: Element | Document
    readonly defaultOptions?: unknown
    contains(element: Element): boolean
}

/**
 * Where `drag()`, `wheel()` and `animateLayout()` reach pose code.
 * `pose()` fills these in, so code that never makes a pose doesn't
 * include it.
 */
export const poseHooks: {
    drag?: (layout: PoseLayout, options?: any) => VoidFunction
    wheel?: (layout: PoseLayout, options?: any) => VoidFunction
    layout?: <B extends LayoutOwner>(
        builders: B[]
    ) =>
        | {
              posed: Set<Element>
              update(): void
              start(): Map<B, unknown[]>
          }
        | undefined
} = {}

export const isPoseLayout = (target: any): target is PoseLayout =>
    !!target && typeof target.shown === "function" && "arrangement" in target
