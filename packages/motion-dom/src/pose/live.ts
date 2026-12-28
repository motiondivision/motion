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
    transitionFor(element: HTMLElement): unknown
}

/**
 * Where `animateLayout()` reaches pose code. The `animateLayout` that
 * the pose entry exports fills it in, so the plain one carries none.
 */
export const poseHooks: {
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
