import type {
    AnimationPlayState,
    AnimationPlaybackControls,
    AnimationPlaybackControlsWithThen,
} from "./types"

type Controls = AnimationPlaybackControls

/**
 * Playback controls over several animations at once. Getters read the
 * first animation (durations: the longest), setters and methods apply to
 * every animation.
 */
export class GroupAnimation<_T = any> implements AnimationPlaybackControls {
    animations: Controls[];
    [key: string]: any

    constructor(animations: (Controls | undefined | null)[]) {
        this.animations = animations.filter(Boolean) as Controls[]
    }

    /**
     * Resolves once every animation has finished. Read again after a
     * replay to wait for the new run.
     */
    get finished(): Promise<any> {
        return Promise.all(this.animations.map((a) => a.finished))
    }

    get_(key: string) {
        return (this.animations[0] as any)?.[key]
    }

    set_(key: string, value: any) {
        for (const animation of this.animations) (animation as any)[key] = value
    }

    max_(key: string) {
        let max = 0
        for (const animation of this.animations) {
            max = Math.max(max, (animation as any)[key] || 0)
        }
        return max
    }

    run_(method: string) {
        for (const animation of this.animations) (animation as any)[method]()
    }

    get time(): number {
        return this.get_("time")
    }

    set time(time: number) {
        this.set_("time", time)
    }

    get speed(): number {
        return this.get_("speed")
    }

    set speed(speed: number) {
        this.set_("speed", speed)
    }

    get startTime(): number | null {
        return this.get_("startTime")
    }

    get state(): AnimationPlayState {
        return this.get_("state") || "idle"
    }

    get duration() {
        return this.max_("duration")
    }

    get iterationDuration() {
        return this.max_("iterationDuration")
    }

    attachTimeline(timeline: any) {
        const detach = this.animations.map((a) => a.attachTimeline?.(timeline))
        return () => detach.forEach((d) => d?.())
    }

    play() {
        this.run_("play")
    }

    pause() {
        this.run_("pause")
    }

    stop() {
        this.run_("stop")
    }

    cancel() {
        this.run_("cancel")
    }

    complete() {
        this.run_("complete")
    }
}

/**
 * A group that can be awaited.
 */
export class GroupAnimationWithThen<_T = any>
    extends GroupAnimation<_T>
    implements AnimationPlaybackControlsWithThen
{
    then(onResolve: VoidFunction, onReject?: VoidFunction) {
        return this.finished.then(onResolve, onReject)
    }
}
