import { cancelFrame, frame, frameData, resize, Process } from "motion-dom"
import { noop } from "motion-utils"
import { createScrollInfo, updateScrollInfo } from "./info"
import type { Insets } from "./offsets/inset"
import { createOnScrollHandler } from "./on-scroll-handler"
import {
    OnScrollHandler,
    OnScrollInfo,
    ScrollInfo,
    ScrollInfoOptions,
} from "./types"

/**
 * What everything that listens to a container shares.
 */
interface ContainerState {
    info: ScrollInfo
    handlers: Set<OnScrollHandler>
    listener: VoidFunction
    stop: VoidFunction

    /**
     * The container's frame read of its scroll size, and how many of its
     * subscribers asked for it, so it stops when the last of them does.
     */
    checkSize?: Process
    numTracking: number
}

const containers = new WeakMap<Element, ContainerState>()

export type ScrollTargets = Array<HTMLElement>

function createContainerState(container: Element): ContainerState {
    const handlers = new Set<OnScrollHandler>()
    const info = createScrollInfo()

    const measureAll = () => {
        updateScrollInfo(container, info, frameData.timestamp)

        const insets: Insets = new Map()
        for (const handler of handlers) {
            handler.measure(info, insets)
        }

        frame.preUpdate(notifyAll)
    }

    const notifyAll = () => {
        for (const handler of handlers) {
            handler.notify()
        }
    }

    const listener = () => frame.read(measureAll)

    const target = container === document.scrollingElement ? window : container
    window.addEventListener("resize", listener)
    const stopResize =
        container !== document.documentElement && resize(container, listener)
    target.addEventListener("scroll", listener)

    listener()

    return {
        info,
        handlers,
        listener,
        numTracking: 0,
        stop: () => {
            target.removeEventListener("scroll", listener)
            stopResize && stopResize()
            window.removeEventListener("resize", listener)
        },
    }
}

export function scrollInfo(
    onScroll: OnScrollInfo,
    {
        container = document.scrollingElement as Element,
        trackContentSize = false,
        ...options
    }: ScrollInfoOptions = {}
) {
    if (!container) return noop as VoidFunction

    let state = containers.get(container)!
    if (!state) {
        containers.set(container, (state = createContainerState(container)))
    }

    const { handlers, listener } = state
    const handler = createOnScrollHandler(
        container,
        onScroll,
        options.target || options.offset ? createScrollInfo() : state.info,
        options
    )
    handlers.add(handler)

    /**
     * Detect changes in content size by checking it every frame.
     */
    if (trackContentSize && !state.numTracking++) {
        let { scrollWidth, scrollHeight } = container

        state.checkSize = frame.read(() => {
            const width = container.scrollWidth
            const height = container.scrollHeight

            if (scrollWidth !== width || scrollHeight !== height) {
                listener()
                scrollWidth = width
                scrollHeight = height
            }
        }, true)
    }

    frame.read(listener, false, true)

    return () => {
        cancelFrame(listener)

        if (!handlers.delete(handler)) return

        /**
         * The last subscriber tracking content size stops the frame read,
         * even while others still listen to scroll.
         */
        if (trackContentSize && !--state.numTracking) {
            cancelFrame(state.checkSize!)
        }

        /**
         * If no more handlers, stop listening too. The state goes with them,
         * as a measure still queued from this listener would otherwise
         * notify handlers added by a later scrollInfo call.
         */
        if (!handlers.size) {
            containers.delete(container)
            state.stop()
        }
    }
}
