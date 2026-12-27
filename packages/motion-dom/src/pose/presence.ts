import type { Pose } from "./math"
import type { PoseLayout, Slot } from "./pose"

/**
 * How items arrive and leave when `layout.items()` changes a collection
 * inside `animateLayout()`: an offset from the item's pose. Translations
 * and rotations add, `scale` and `opacity` multiply.
 *
 * @public
 */
export interface ItemPresence {
    enter?: Pose
    exit?: Pose
}

export const defaultPresence: Pose = { opacity: 0, scale: 0.85 }

const added = ["x", "y", "z", "rotateX", "rotateY", "rotateZ"] as const

/**
 * A pose offset by a presence pose.
 */
export function combine(p: Pose, d: Pose = defaultPresence): Pose {
    const out: Pose = { ...p }
    for (const key of added) if (d[key]) out[key] = (p[key] || 0) + d[key]!
    out.scale = (p.scale ?? 1) * (d.scale ?? 1)
    out.opacity = (p.opacity ?? 1) * (d.opacity ?? 1)
    return out
}

/**
 * An item that has left a collection and is still being shown on its
 * way out. It's out of the layout's order, out of the flow of the page
 * and out of the way of the pointer.
 */
export interface Exit {
    readonly slot: Slot
    /**
     * Where it's shown now, from its slot.
     */
    pose: Pose
    set(pose: Pose): void
    /**
     * Back to how it was before it left: it's coming back.
     */
    restore(): void
    /**
     * Gone: out of the DOM.
     */
    finish(): void
}

const popped = [
    "position",
    "left",
    "top",
    "width",
    "height",
    "margin",
    "boxSizing",
    "transform",
    "opacity",
    "zIndex",
    "pointerEvents",
] as const

/**
 * Take a leaving item out of the flow at its old slot, so the items that
 * stay can move into its place while it's still shown.
 *
 * `own` is what the layout noted of its styles before posing it.
 */
export function leave(
    layout: PoseLayout,
    el: HTMLElement,
    slot: Slot,
    pose: Pose,
    own?: string[]
): Exit {
    const { style } = el
    const saved = popped.map((key) => style[key])
    /**
     * transform, opacity, zIndex, pointerEvents: as before posing.
     */
    own?.forEach((value, i) => (saved[7 + i] = value))
    const inert = el.inert
    const exits: Map<HTMLElement, Exit> = (layout as any).exits
    const write: (el: HTMLElement, p: Pose) => void = (layout as any).write

    Object.assign(style, {
        position: "absolute",
        left: slot.x - slot.width / 2 + "px",
        top: slot.y - slot.height / 2 + "px",
        width: slot.width + "px",
        height: slot.height + "px",
        margin: "0",
        boxSizing: "border-box",
    })
    el.inert = true

    const restore = () => {
        if (exits.get(el) !== exit) return
        exits.delete(el)
        popped.forEach((key, i) => (style[key] = saved[i]))
        el.inert = inert
    }

    const exit: Exit = {
        slot,
        pose,
        set(p) {
            if (exits.get(el) !== exit) return
            exit.pose = p
            write(el, p)
            style.pointerEvents = "none"
        },
        restore,
        finish() {
            if (exits.get(el) !== exit) return
            el.remove()
            restore()
        },
    }
    exits.set(el, exit)
    exit.set(pose)
    return exit
}
