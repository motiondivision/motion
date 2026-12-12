import { animateMotionValue } from "../animation/animate-motion-value"
import { getValueTransition } from "../animation/transition"
import { frame } from "../frame"
import { time } from "../frame/time"
import { noop } from "../utils/noop"
import { motionValue } from "../value"
import { releaseLayer } from "./budget"
import { activate } from "./frame"
import type { LayoutClock, LayoutTrack, ProjectionNode } from "./node"
import { disposeNode } from "./registry"

/**
 * Ends a lead's crossfade: it is shown, the nodes that faded out stay
 * hidden behind it, and those put back in the document to fade out are
 * removed.
 */
export const endFade = (lead: ProjectionNode) => {
    lead.fadeTrack_ = undefined
    lead.fade_ = 0
    lead.follows_.forEach((follow) => {
        if (follow.fade_) {
            follow.fade_ = 0
            follow.hidden_ = 1
        }
        follow.exit_ && disposeNode(follow)
    })
    activate(lead)
}

const endTrack = (track: LayoutTrack) => {
    const node = track.node_
    if (track.stopped_) return
    node.fadeTrack_ === track && endFade(node)
    if (node.track_ === track) {
        node.track_ = undefined
        releaseLayer(node)
        activate(node)
        node.ve_.notify("LayoutAnimationComplete")
    }
}

/**
 * A clock: one animation of the layout progress (0 to 1) with
 * `transition`, which the tracks of every node that starts with it
 * follow. Its controls are those of the animation.
 */
export const createClock = (transition: any): LayoutClock => {
    const value = motionValue(0)
    const tracks: LayoutTrack[] = []
    const valueTransition: any = getValueTransition(transition, "layout") || {}
    /**
     * Runs on the frame loop like any animation, but while paused it
     * renders the time it holds without finishing, even at its end.
     */
    const driver = (update: (t: number) => void) => {
        const run = ({ timestamp }: { timestamp: number }) =>
            clock?.state === "paused"
                ? clock.sample(clock.time * 1000)
                : update(timestamp)
        return {
            start: (keepAlive = true) => frame.update(run, keepAlive),
            stop: () => frame.update.cancel(run),
            now: time.now,
        }
    }
    const clock: LayoutClock = animateMotionValue("layout", value, [0, 1], {
        driver,
        ...valueTransition,
        onComplete: () => {
            tracks.forEach(endTrack)
            valueTransition.onComplete?.()
        },
        onStop: () => tracks.forEach((track) => track.stop()),
        onCancel: () => tracks.forEach(endTrack),
    })(noop) as LayoutClock
    clock.tracks = tracks
    clock.value_ = value
    return clock
}

/**
 * Starts `node` on `clock`. Stopping the track leaves the node where it
 * is, while the clock's other tracks go on.
 */
export const addTrack = (clock: LayoutClock, node: ProjectionNode) => {
    const track: LayoutTrack = {
        parent: clock,
        node_: node,
        frozen_: 0,
        get state() {
            return track.stopped_ ? "idle" : clock.state
        },
        stop() {
            if (!track.stopped_ && node.track_ === track) {
                track.frozen_ = clock.value_.get()
                track.stopped_ = true
                releaseLayer(node)
                activate(node)
            }
        },
    }
    clock.tracks.push(track)
    node.track_ = track
    activate(node)
    node.ve_.notify("LayoutAnimationStart")
    return track
}
