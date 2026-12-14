import { animation, exit } from "./animation"
import { focus, hover, inView, pinch, tap } from "./definitions"
import { drag, pan } from "./drag-measure"
import { layout } from "./layout-fetched"
import { renderer } from "./renderer"

export { domAnimation } from "./dom-animation"

/** `domAnimation` with pan and drag. */
export const domDrag = {
    renderer,
    animation,
    exit,
    hover,
    tap,
    focus,
    inView,
    pan,
    drag,
}

/** `domAnimation` with layout animations. */
export const domLayout = {
    renderer,
    animation,
    exit,
    hover,
    tap,
    focus,
    inView,
    layout,
}

/** Every feature but pinch. */
export const domMax = {
    renderer,
    animation,
    exit,
    hover,
    tap,
    focus,
    inView,
    pan,
    drag,
    layout,
}

/** The pinch gesture (with the renderer, for `m` components). */
export const pinchFeatures = { renderer, pinch }

/** The renderer with animations and exit animations only. */
export const domMin = { renderer, animation, exit }
