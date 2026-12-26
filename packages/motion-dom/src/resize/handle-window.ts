import { WindowResizeHandler } from "./types"

const windowCallbacks = new Set<WindowResizeHandler>()

const notifyAll = () => {
    const info = {
        get width() {
            return window.innerWidth
        },
        get height() {
            return window.innerHeight
        },
    }

    windowCallbacks.forEach((callback) => callback(info))
}

export function resizeWindow(callback: WindowResizeHandler) {
    windowCallbacks.add(callback)

    /**
     * Adding the same listener again does nothing, so every callback shares
     * one.
     */
    window.addEventListener("resize", notifyAll)

    return () => {
        windowCallbacks.delete(callback)

        if (!windowCallbacks.size) {
            window.removeEventListener("resize", notifyAll)
        }
    }
}
