import type { AnimationPlaybackControls } from "../animation/types"

export type ViewAnimationControls = Omit<
    AnimationPlaybackControls,
    "then" | "cancel"
> & { animations: Animation[] }

/**
 * Playback controls over the WAAPI animations of a view transition
 * (seconds, like every Motion control). `finished` defaults to all of
 * them finishing (never, if one is cancelled).
 */
export const toViewControls = (
    animations: Animation[],
    finished = Promise.all(animations.map((a) => a.finished))
): ViewAnimationControls => {
    const [first] = animations
    const each = (method: "play" | "pause" | "finish") => () =>
        animations.forEach((animation) => animation[method]())
    const set = (key: "currentTime" | "playbackRate", value: number) =>
        animations.forEach((animation) => (animation[key] = value))

    const complete = each("finish")

    return {
        animations,
        finished,
        play: each("play"),
        pause: each("pause"),
        complete,
        stop: complete,
        get time() {
            return (Number(first?.currentTime) || 0) / 1000
        },
        set time(time: number) {
            set("currentTime", time * 1000)
        },
        get speed() {
            return first ? first.playbackRate : 1
        },
        set speed(speed: number) {
            set("playbackRate", speed)
        },
        get state() {
            return first ? first.playState : "finished"
        },
        get duration() {
            let longest = 0
            for (const { effect } of animations) {
                longest = Math.max(
                    longest,
                    Number(effect!.getComputedTiming().duration) || 0
                )
            }
            return longest / 1000
        },
    } as any
}
