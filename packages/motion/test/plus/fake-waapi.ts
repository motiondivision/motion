/**
 * Enough of a WAAPI Animation (for a stubbed `Element.prototype.animate`)
 * for the engine to start, time and finish it. Its time follows the clock.
 */
export function fakeAnimation(this: Element, _keyframes: any, options: any) {
    let resolve: VoidFunction
    const finished = new Promise<void>((r) => (resolve = r))
    const start = performance.now()
    let held: number | undefined
    const animation: any = {
        get currentTime() {
            return held ?? performance.now() - start
        },
        set currentTime(t: number) {
            held = t
        },
        startTime: null,
        playbackRate: 1,
        playState: "running",
        finished,
        onfinish: null,
        effect: {
            getComputedTiming: () => ({
                duration: options?.duration,
                delay: options?.delay,
            }),
            getTiming: () => options,
            updateTiming: () => {},
            target: this,
            pseudoElement: options?.pseudoElement,
        },
        options,
        cancel() {
            animation.playState = "idle"
        },
        finish() {
            if (animation.playState === "idle") return
            animation.playState = "finished"
            resolve()
            animation.onfinish?.()
        },
        pause() {
            held = animation.currentTime
            animation.playState = "paused"
        },
        play() {
            held = undefined
            animation.playState = "running"
        },
        commitStyles() {},
        addEventListener() {},
        removeEventListener() {},
    }
    setTimeout(
        () => animation.finish(),
        (options?.duration ?? 0) + (options?.delay ?? 0) + 10
    )
    return animation
}
