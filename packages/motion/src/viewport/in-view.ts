import { addToScope, bindToScope } from "../scope/current"
import { noop } from "../utils/noop"
import {
    resolveElements,
    type ElementOrSelector,
} from "../utils/resolve-elements"

type Entry = IntersectionObserverEntry

export type ViewChangeHandler = (entry: Entry) => void

export interface InViewOptions {
    root?: Element | Document
    margin?: string
    amount?: "some" | "all" | number
}

interface Pool {
    io_: IntersectionObserver
    handlers_: Map<Element, Set<ViewChangeHandler>>
}

/**
 * Observers shared by every `inView` with the same root, margin and
 * amount. Keyed by root (this map itself stands in for the viewport).
 */
const pools = new WeakMap<object, Record<string, Pool>>()

/**
 * Calls `onStart(element, entry)` when an element enters the viewport. If
 * it returns a function, that is called when the element leaves, and
 * `onStart` fires again on the next enter. Otherwise the element is
 * watched until its first enter only.
 */
export const inView = (
    target: ElementOrSelector,
    onStart: (element: Element, entry: Entry) => void | ViewChangeHandler,
    { root, margin, amount = "some" }: InViewOptions = {}
): VoidFunction => {
    if (typeof IntersectionObserver === "undefined") return noop

    const threshold = amount === "all" ? 1 : +amount || 0
    let byRoot = pools.get(root || pools)!
    byRoot || pools.set(root || pools, (byRoot = {}))
    const handlers = new Map<Element, Set<ViewChangeHandler>>()
    const key = margin + "|" + threshold
    const { io_: io, handlers_: all }: Pool = (byRoot[key] ||= {
        handlers_: handlers,
        io_: new IntersectionObserver(
            (entries) =>
                entries.forEach((entry) =>
                    handlers
                        .get(entry.target)
                        ?.forEach((handler) => handler(entry))
                ),
            { root, rootMargin: margin, threshold }
        ),
    })

    const stops = resolveElements(target).map((element) => {
        let onLeave: ViewChangeHandler | void

        const stop = () => {
            const set = all.get(element)
            if (set?.delete(handler) && !set.size) {
                all.delete(element)
                // The last element: the observer goes, a new one is made
                if (all.size) {
                    io.unobserve(element)
                } else {
                    io.disconnect()
                    delete byRoot[key]
                }
            }
        }

        const handler = bindToScope((entry: Entry) => {
            const isInView =
                entry.isIntersecting && !(entry.intersectionRatio < threshold)
            // Repeated reports of the same state are ignored
            if (isInView ? onLeave : !onLeave) return
            if (isInView) {
                onLeave = onStart(element, entry)
                typeof onLeave === "function" || stop()
            } else {
                onLeave!(entry)
                onLeave = undefined
            }
        })

        const set = all.get(element)
        // Observe again, so this handler hears the element's current state
        set
            ? set.add(handler) && io.unobserve(element)
            : all.set(element, new Set([handler]))
        io.observe(element)
        return stop
    })

    return addToScope(() => stops.forEach((stop) => stop()))
}
