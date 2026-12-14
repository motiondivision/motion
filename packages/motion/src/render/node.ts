import { cancelFrame, frame } from "../frame"
import type { MotionValue } from "../value"
import { transformProps } from "./transform-props"

/**
 * Writes the dirty keys of a node to its element (or object).
 */
export type Writer = (node: RenderNode) => void

/**
 * The renderer of one element: it tracks the motion values bound to it and
 * writes those that changed once per frame, in the render step.
 *
 * A node either stands alone (the "light node" that `styleEffect()` and
 * `animate()` keep for an element with no visual element) or belongs to a
 * visual element (`owner_`), which renders it and holds its latest values.
 * A light node has no `scheduleRender` and no `latestValues`.
 */
export interface RenderNode {
    /**
     * Never set: tells a light node from a visual element in
     * `visualElementStore` (`entry.scheduleRender` narrows to the latter).
     */
    scheduleRender?: undefined
    /** The motion values bound to the node, by key. */
    values: Map<string, MotionValue>

    /**
     * Binds `value` to `key`: the node renders when it changes (and the
     * owner sees it in `latestValues`), but doesn't write it to the
     * element. Replaces an earlier binding of `key`. Returns a function
     * that unbinds it (a no-op once `key` is bound again).
     */
    set(key: string, value: MotionValue): VoidFunction

    /** The element or object written to. */
    element_: any
    /** The element's style, kept to skip the DOM getter each frame. */
    style_?: CSSStyleDeclaration
    write_: Writer
    /** The visual element that owns this node. */
    owner_?: any
    /** Bound keys that are written to the element. */
    writable_: Set<string>
    /** Keys changed since the last write, each once. */
    dirty_: string[]
    /**
     * The latest values of a light node: of bound keys, and the last
     * values of keys no longer bound.
     */
    statics_: Record<string, any>
    /** Whether some bound keys aren't written. */
    hidden_?: boolean
    /** Marks `key` changed and schedules a render. */
    mark_(key: string): void
    /** The current value of `key`, read at render time. */
    get_(key: string): any
    /** Writes the node (through its owner if it has one). */
    render_(): void
    /** Waits in the render queue. */
    queued_?: boolean
    /** The render step run it was queued in (0 outside the step). */
    queuedIn_?: number
    /** Whether an SVG element got its transform box and origin. */
    box_?: boolean
    /** Whether the last transform built wasn't "none". */
    shown_?: boolean
    /** The unbind function of each bound key. */
    unbinds_: Map<string, VoidFunction>
    /** The WAAPI animation playing its transform on the compositor. */
    waapi_?: Animation
    /**
     * Moves the animations of its transform from the compositor to the
     * main thread now (projection measures the element).
     */
    handOff_?: VoidFunction
}

export const isTransformKey = (key: string) =>
    transformProps.has(key) || key === "pathRotation" || key === "transform"

/**
 * Nodes waiting to render, in the order they were marked: one render
 * callback writes them all. `spare` keeps the other array's storage.
 */
let queue: RenderNode[] = []
let spare: RenderNode[] = []

const renderNodes = () => {
    const run = frame.render.run_!
    const list = queue
    queue = spare
    spare = list
    for (let i = 0; i < list.length; i++) {
        const node = list[i]
        if (!node.queued_) continue
        // Marked while this step ran: it renders in the next frame.
        if (node.queuedIn_! >= run) {
            queue.push(node)
            frame.render(renderNodes)
        } else {
            node.queued_ = false
            node.render_()
        }
    }
    while (list.length) list.pop()
}

/**
 * Marks `key` of `node` changed and queues the node for the render step.
 */
const markKey = (node: RenderNode, key: string) => {
    const dirty = node.dirty_
    dirty.includes(key) || dirty.push(key)
    if (!node.queued_) {
        node.queued_ = true
        node.queuedIn_ = frame.render.run_
        queue.push(node)
        frame.render(renderNodes)
    }
}

/**
 * Whether some bound keys aren't written (bound with `node.set` alone).
 */
export const syncHidden = (node: RenderNode) => {
    node.hidden_ = node.values.size !== node.writable_.size
}

export const createNode = (
    element: any,
    write: Writer,
    owner?: any
): RenderNode => {
    const values = new Map<string, MotionValue>()
    const unbinds = new Map<string, VoidFunction>()
    const writable = new Set<string>()
    /**
     * The latest value of every key a light node knows: bound values as
     * they change, and the last values of keys no longer bound.
     */
    const latest: Record<string, any> = {}

    const node: RenderNode = {
        values,
        element_: element,
        write_: write,
        owner_: owner,
        writable_: writable,
        dirty_: [],
        statics_: latest,
        hidden_: false,
        queued_: false,
        queuedIn_: 0,
        mark_: (key) => markKey(node, key),
        get_: (key) => (owner ? owner.latestValues[key] : latest[key]),
        unbinds_: unbinds,
        render_: () => (owner ? owner.renderFrame_() : write(node)),
        set: (key, value) => {
            unbinds.get(key)?.()
            values.set(key, value)
            latest[key] = value.get()
            /**
             * A visual element marks its values itself, from the one
             * listener that also keeps its latest values.
             */
            const offChange = owner
                ? undefined
                : value.on("change", (v) => {
                      latest[key] = v
                      markKey(node, key)
                  })
            /**
             * An identity transform is written as "none" only once no
             * transform value animates, so render again when one ends.
             */
            const offComplete =
                isTransformKey(key) &&
                value.on("animationComplete", () => markKey(node, key))
            const unbind = () => {
                if (unbinds.get(key) === unbind) {
                    offChange?.()
                    offComplete && offComplete()
                    unbinds.delete(key)
                    values.delete(key)
                    writable.delete(key)
                    syncHidden(node)
                    const i = node.dirty_.indexOf(key)
                    i < 0 || node.dirty_.splice(i, 1)
                    latest[key] = value.get()
                }
            }
            unbinds.set(key, unbind)
            writable.delete(key)
            syncHidden(node)
            return unbind
        },
    }

    return node
}

/**
 * The style of the node's element.
 */
export const styleOf = (node: RenderNode): any =>
    node.style_ || (node.style_ = node.element_.style)

/**
 * Empties a node's dirty keys. Popping keeps the array's storage, which
 * setting its length to 0 would drop (and allocate again next frame).
 */
export const clearDirty = (node: RenderNode) => {
    const { dirty_ } = node
    while (dirty_.length) dirty_.pop()
}

/**
 * Whether the node writes `key`: every key except those bound with
 * `node.set` alone.
 */
export const isWritable = (node: RenderNode, key: string) =>
    !node.hidden_ || node.writable_.has(key) || !node.values.has(key)

/**
 * The value of `key` if the node writes it.
 */
export const readWritable = (node: RenderNode, key: string) =>
    isWritable(node, key) ? node.get_(key) : undefined

/**
 * Unbinds every value of a node and forgets every key, so it writes
 * nothing more.
 */
export const releaseNode = (node: RenderNode) => {
    node.unbinds_.forEach((unbind) => unbind())
    clearDirty(node)
    for (const key in node.statics_) delete node.statics_[key]
    cancelRender(node)
}

/**
 * Cancels the node's scheduled render.
 */
export const cancelRender = (node: RenderNode) => {
    node.queued_ = false
    cancelFrame(node.render_)
}
