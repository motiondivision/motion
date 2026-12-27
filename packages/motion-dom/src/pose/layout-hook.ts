import type { AnimationOptions } from "../animation/types"
import { capturePose } from "./animate-pose"
import { animateLayout as animateLayoutAlone } from "../layout/animate-layout"
import { liveLayouts, poseHooks, type LayoutOwner } from "./live"
import type { Pose } from "./math"
import type { PoseLayout } from "./pose"
import { captureSpace } from "./shared"

/**
 * `animateLayout()` with `pose()`: before the update, note where posed
 * items and layout elements in posed 3D space are shown. Registered by
 * `pose()`, so `animateLayout()` carries none of it otherwise.
 */
export function poseLayoutHook<B extends LayoutOwner>(builders: B[]) {
    const posed = new Set<Element>()
    const poses: [ReturnType<typeof capturePose>, PoseLayout, B][] = []
    const owned = new Map<B, PoseLayout[]>()
    liveLayouts.forEach((layout) => {
        const owner = builders.find((b) => b.contains(layout.parent))
        if (!owner) return
        ;(layout as any).measure()
        owned.set(owner, [...(owned.get(owner) || []), layout])
        poses.push([capturePose(layout), layout, owner])
        layout.elements.forEach((el) => posed.add(el))
    })
    if (!poses.length) return

    /**
     * Layout elements in the 3D spaces poses describe move in that space.
     */
    const spaces = [...owned].map(([owner, layouts]) => {
        const space = captureSpace(owner.scope, layouts)
        space.skip.forEach((el) => posed.add(el))
        return [space, owner] as const
    })

    const animations = new Map<B, unknown[]>()
    const add = (owner: B, a: unknown) =>
        animations.set(owner, [...(animations.get(owner) || []), a])
    const returning = new Map<PoseLayout, Map<number, Pose>>()
    const options = (owner: B) => owner.defaultOptions as AnimationOptions

    return {
        posed,
        /**
         * Once the DOM has changed, before projection sees new members.
         */
        update() {
            /**
             * Items `layout.items()` added are posed too.
             */
            poses.forEach(([, layout]) =>
                layout.elements.forEach((el) => posed.add(el))
            )
            for (const [space, owner] of spaces) {
                const started = space.start(
                    (el) => (owner.transitionFor(el) || {}) as any
                )
                space.skip.forEach((el) => posed.add(el))
                started.animations.forEach((a) => add(owner, a))
                started.returning.forEach((v, k) => returning.set(k, v))
            }
        },
        /**
         * After projection's update: start the poses.
         */
        start() {
            for (const [start, layout, owner] of poses) {
                const animation = start(
                    layout.arrangement || null,
                    options(owner) as any,
                    returning.get(layout),
                    true
                )
                animation && add(owner, animation)
            }
            return animations
        },
    }
}

/**
 * `animateLayout()` that also animates poses: posed items, layout
 * elements in posed 3D space and shared ids across them. Exported as
 * `animateLayout` by the pose entry.
 *
 * @public
 */
export const animateLayoutWithPoses = ((...args: any[]) => {
    poseHooks.layout = poseLayoutHook
    return (animateLayoutAlone as any)(...args)
}) as typeof animateLayoutAlone
