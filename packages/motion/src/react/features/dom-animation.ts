import { animation, exit } from "./animation"
import { focus, hover, inView, tap } from "./definitions"
import { renderer } from "./renderer"

/**
 * The renderer, animations, variants, exit, hover, tap, focus and in-view gestures: the
 * features `motion` components of motion/react have from the start.
 */
export const domAnimation = {
    renderer,
    animation,
    exit,
    hover,
    tap,
    focus,
    inView,
}
