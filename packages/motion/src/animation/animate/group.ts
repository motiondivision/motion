import {
    getFinished,
    renew,
    settle,
    type Finishable,
} from "../controls/finished"
import { GroupAnimationWithThen } from "../GroupAnimation"
import type { AnimationPlaybackControls } from "../types"

/**
 * The controls `animate()` returns: one group over every value it
 * started. `finished` resolves (and `onComplete` runs) once every value
 * has finished by itself, so never after `stop()`, `cancel()` or an
 * interruption. Played again after finishing, it waits for the new run.
 */
export class AnimateGroup extends GroupAnimationWithThen implements Finishable {
    finished_?: Promise<void>
    resolve_?: VoidFunction
    settled_?: boolean
    done_ = 0
    onComplete_?: VoidFunction

    constructor(onComplete?: VoidFunction) {
        super([])
        this.onComplete_ = onComplete
    }

    get finished(): Promise<any> {
        return getFinished(this)
    }

    /**
     * Adds an animation. Returns what it calls when it finishes by itself.
     */
    add_(animation?: AnimationPlaybackControls) {
        animation && this.animations.push(animation)
    }

    /**
     * Called by each value as it finishes, and once more when every value
     * has started (so nothing resolves early).
     */
    childDone_ = () => {
        if (++this.done_ > this.animations.length) {
            settle(this)
            this.onComplete_?.()
        }
    }

    play() {
        if (this.settled_) {
            renew(this)
            // Nothing to play (no subject) finishes again at once.
            this.done_ = 0
            this.childDone_()
        }
        super.play()
    }
}
