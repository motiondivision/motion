import { addToScope } from "../scope/current"
import { noop } from "../utils/noop"
import {
    resolveElements,
    type ElementOrSelector,
} from "../utils/resolve-elements"

export interface ResizeInfo {
    readonly width: number
    readonly height: number
}

export type ResizeHandler = (element: Element, info: ResizeInfo) => void

export type WindowResizeHandler = (info: ResizeInfo) => void

const elementHandlers = new Map<Element, Set<ResizeHandler>>()
const windowHandlers = new Set<WindowResizeHandler>()

/**
 * One ResizeObserver for every element, created at the first element
 * subscription and stopped when the last one leaves.
 */
let observer: ResizeObserver | undefined

/**
 * Border box size, read only when asked for.
 */
const size = (
    entry: ResizeObserverEntry,
    box: "inlineSize" | "blockSize",
    rect: "width" | "height"
): number => {
    const borderBox: any = entry.borderBoxSize
    return (borderBox?.[0] || borderBox)?.[box] ?? entry.contentRect[rect]
}

const notifyElements = (entries: ResizeObserverEntry[]) =>
    entries.forEach((entry) => {
        const info = {
            get width() {
                return size(entry, "inlineSize", "width")
            },
            get height() {
                return size(entry, "blockSize", "height")
            },
        }
        elementHandlers
            .get(entry.target)
            ?.forEach((handler) => handler(entry.target, info))
    })

const windowSize: ResizeInfo = {
    get width() {
        return innerWidth
    },
    get height() {
        return innerHeight
    },
}

const notifyWindow = () =>
    windowHandlers.forEach((handler) => handler(windowSize))

/**
 * `resize(callback)` calls back with the viewport size when the window
 * resizes. `resize(target, callback)` calls back with each element and its
 * border box size when it resizes (and once when first observed).
 */
export function resize(onResize: WindowResizeHandler): VoidFunction
export function resize(
    target: ElementOrSelector,
    onResize: ResizeHandler
): VoidFunction
export function resize(
    target: ElementOrSelector | WindowResizeHandler,
    onResize?: ResizeHandler
): VoidFunction {
    if (typeof target === "function") {
        if (typeof window === "undefined") return noop
        // One entry per subscription, even with a shared callback
        const handler: WindowResizeHandler = (info) => target(info)
        windowHandlers.size || addEventListener("resize", notifyWindow)
        windowHandlers.add(handler)
        return addToScope(() => {
            windowHandlers.delete(handler)
            windowHandlers.size || removeEventListener("resize", notifyWindow)
        })
    }

    if (typeof ResizeObserver === "undefined") return noop
    observer ||= new ResizeObserver(notifyElements)
    const elements = resolveElements(target)
    const handler: ResizeHandler = (element, info) => onResize!(element, info)

    elements.forEach((element) => {
        let handlers = elementHandlers.get(element)
        if (!handlers) {
            elementHandlers.set(element, (handlers = new Set()))
            observer!.observe(element)
        }
        handlers.add(handler)
    })

    return addToScope(() =>
        elements.forEach((element) => {
            const handlers = elementHandlers.get(element)
            if (handlers?.delete(handler) && !handlers.size) {
                elementHandlers.delete(element)
                observer?.unobserve(element)
                if (!elementHandlers.size) {
                    // Test mocks may lack disconnect
                    observer?.disconnect?.()
                    observer = undefined
                }
            }
        })
    )
}
