import { animateSingleValue } from "../animation/animate/single-value"
import type { ValueAnimationTransition } from "../animation/types"
import { motionValue } from "../value"
import { localPoint } from "./local"
import type { Pose } from "./math"
import type { PoseLayout } from "./pose"

const turn = (d: number) => d - 360 * Math.round(d / 360)

const visible = (el: Element) =>
    el.isConnected &&
    ((el as any).checkVisibility
        ? (el as any).checkVisibility({ visibilityProperty: true })
        : getComputedStyle(el).display !== "none" &&
          getComputedStyle(el).visibility !== "hidden")

/**
 * Shared `data-layout-id`s between posed items and flat elements, for
 * `animateLayout()`. Before the update, note how each posed item with
 * an id is shown, and where each flat element with the same id is.
 *
 * After it, a flat element that appeared opens from the posed item, in
 * its 3D pose, and a posed item that reappeared returns from where the
 * flat element was. Projection leaves the flat elements alone (`skip`).
 */
export function captureShared(
    layouts: PoseLayout[],
    scope: Element | Document
) {
    const skip = new Set<Element>()
    const items: {
        layout: PoseLayout
        index: number
        id: string
        shown: boolean
        pose: Pose
        others: Map<Element, DOMRect | false>
    }[] = []

    for (const layout of layouts) {
        const values = layout.read()
        layout.elements.forEach((el, index) => {
            const id = el.getAttribute("data-layout-id")
            if (!id) return
            const others = new Map<Element, DOMRect | false>()
            scope
                .querySelectorAll(`[data-layout-id=${JSON.stringify(id)}]`)
                .forEach((other) => {
                    if (
                        layouts.some((l) =>
                            l.elements.includes(other as HTMLElement)
                        )
                    )
                        return
                    skip.add(other)
                    others.set(
                        other,
                        visible(other) && other.getBoundingClientRect()
                    )
                })
            items.push({
                layout,
                index,
                id,
                others,
                shown: visible(el),
                pose: (layout.arrangement && layout.shown(index, values)) || {},
            })
        })
    }

    /**
     * Once the DOM has changed: start flat elements that opened, and
     * return the starting poses of posed items that came back.
     */
    function start(transition: ValueAnimationTransition = {}) {
        const returning = new Map<PoseLayout, Map<number, Pose>>()

        for (const item of items) {
            const { layout, index, id } = item
            const el = layout.elements[index]
            const flat = [
                ...scope.querySelectorAll(
                    `[data-layout-id=${JSON.stringify(id)}]`
                ),
            ].find(
                (other) =>
                    !layout.elements.includes(other as HTMLElement) &&
                    visible(other)
            ) as HTMLElement | undefined

            if (flat && !item.others.get(flat) && item.shown) {
                skip.add(flat)
                open(flat, item.layout, index, item.pose, transition)
            } else if (!flat && visible(el)) {
                const from = [...item.others.values()].find(Boolean)
                if (!from) continue
                let poses = returning.get(layout)
                if (!poses) returning.set(layout, (poses = new Map()))
                poses.set(index, returnFrom(layout, index, from))
            }
        }

        return returning
    }

    return { skip, start }
}

/**
 * The pose, from its slot, that shows a posed item over `rect`, in the
 * plane of its parent.
 */
function returnFrom(layout: PoseLayout, index: number, rect: DOMRect): Pose {
    const local = localPoint(layout.parent)
    const y = rect.top + rect.height / 2
    const a = local({ x: rect.left, y })
    const b = local({ x: rect.right, y })
    local.stop()
    const slot = layout.slot(index)
    return {
        x: (a.x + b.x) / 2 - slot.x,
        y: (a.y + b.y) / 2 - slot.y,
        scale: Math.hypot(b.x - a.x, b.y - a.y) / (slot.width || 1),
    }
}

/**
 * Open a flat element from a posed item: start it in the item's pose,
 * seen through its parent's perspective, and bring it to its own box.
 */
function open(
    el: HTMLElement,
    layout: PoseLayout,
    index: number,
    pose: Pose,
    transition: ValueAnimationTransition
) {
    const { parent } = layout
    const slot = layout.slot(index)
    const camera = layout.camera()
    const box = parent.getBoundingClientRect()
    const { style } = el
    const saved = [style.transform, style.transformOrigin]
    style.transform = "none"
    const end = el.getBoundingClientRect()
    const w = end.width || 1
    const h = end.height || 1
    const ax = box.left + parent.clientLeft - end.left
    const ay = box.top + parent.clientTop - end.top
    const s = pose.scale ?? 1

    const progress = motionValue(0)
    const render = (t: number) => {
        const k = 1 - t
        const lerp = (a: number, b: number) => b + (a - b) * k
        style.transformOrigin = "0 0"
        style.transform =
            `translate(${ax * k}px, ${ay * k}px) ` +
            (camera
                ? `translate(${camera.x}px, ${camera.y}px) perspective(${
                      camera.d
                  }px) translate(${-camera.x}px, ${-camera.y}px) `
                : "") +
            `translate3d(${lerp(slot.x + (pose.x || 0), w / 2)}px, ${lerp(
                slot.y + (pose.y || 0),
                h / 2
            )}px, ${(pose.z || 0) * k}px) rotateY(${
                turn(pose.rotateY || 0) * k
            }deg) rotateX(${turn(pose.rotateX || 0) * k}deg) rotateZ(${
                turn(pose.rotateZ || 0) * k
            }deg) scale(${lerp((s * slot.width) / w, 1)}, ${lerp(
                (s * slot.height) / h,
                1
            )}) translate(${-w / 2}px, ${-h / 2}px)`
    }
    progress.on("change", render)
    render(0)

    const finish = () => {
        style.transform = saved[0]
        style.transformOrigin = saved[1]
    }
    return animateSingleValue(progress, 1, {
        duration: 0.6,
        ease: [0.25, 0.1, 0.25, 1],
        ...transition,
        onComplete: () => {
            finish()
            transition.onComplete?.()
        },
        onStop: finish,
    } as ValueAnimationTransition)
}
