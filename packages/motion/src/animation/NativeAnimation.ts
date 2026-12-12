import { spring } from "../generators/spring"
import { type NativeAnimationOptions, WaapiAnimation } from "./waapi/native"
import { readStyle } from "./waapi/style"

export { NativeAnimationWrapper } from "./waapi/wrapper"
export type { NativeAnimationOptions }

/**
 * A WAAPI animation of one value with Motion's playback controls. Times are
 * in milliseconds. Springs (`type: spring` or `"spring"`) play as a
 * `linear()` easing over the spring's duration.
 */
export class NativeAnimation<T = any> extends WaapiAnimation<T> {
    constructor(options: NativeAnimationOptions) {
        super(
            options.type === "spring" ? { ...options, type: spring } : options
        )
    }

    /**
     * The value as the compositor shows it now.
     */
    liveValue() {
        const { element, name, pseudoElement } = this.items_[0].options_
        return readStyle(element, name, pseudoElement)
    }
}
