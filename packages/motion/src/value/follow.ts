import type {
    AnimationPlaybackControls,
    Driver,
    GeneratorOptions,
    KeyframeGenerator,
    ValueTransition,
} from "../animation/types"
import { getGenerator } from "../animation/JSAnimation"
import { frame } from "../frame/index"
import type { FrameData } from "../frame/types"
import { time } from "../frame/time"
import { spring } from "../generators/spring"
import { isMotionValue, motionValue, type MotionValue } from "./index"

export interface FollowValueOptions extends ValueTransition {
    /** Jump to the first new target instead of animating to it. */
    skipInitialAnimation?: boolean
    /** Drives the animation instead of the frame loop (tests). */
    driver?: Driver
}

type FollowSource<V> = V | MotionValue<V>

type MakeGenerator = (
    options: GeneratorOptions<number>
) => KeyframeGenerator<number>

/**
 * Every following value advances in one keep-alive frame callback.
 */
const followers = /* @__PURE__ */ new Set<(timestamp: number) => void>()

const tickFollowers = ({ timestamp }: FrameData) => {
    followers.forEach((update) => update(timestamp))
    followers.size || frame.update.cancel(tickFollowers)
}

const batchDriver: Driver = (update) => ({
    start: () => {
        followers.size || frame.update(tickFollowers, true)
        followers.add(update)
    },
    stop: () => followers.delete(update),
    now: time.now,
})

const numberPrefix = /^-?\d*\.?\d+(?:e[-+]?\d+)?/i

/**
 * Makes `value` animate towards every value it's set to (and towards
 * `source`, when that's a motion value, whenever it changes). Each new
 * target carries on from the current position and velocity. Returns a
 * function that detaches it.
 */
const createFollow =
    (makeGenerator: MakeGenerator) =>
    <V extends string | number>(
        value: MotionValue<V>,
        source: FollowSource<V>,
        options: FollowValueOptions = {}
    ): VoidFunction => {
        const { driver = batchDriver } = options
        let skip = options.skipInitialAnimation
        let set: (v: V) => void
        let target: number
        let unit: string | undefined
        let generator: KeyframeGenerator<number> | undefined
        let startedAt = 0
        let isRetargeting = false
        let hasTicked = false
        let running: ReturnType<Driver> | undefined
        let complete: VoidFunction | undefined
        let resolveRun: VoidFunction | undefined

        const end = () => {
            running?.stop()
            resolveRun?.()
            running = generator = complete = resolveRun = undefined
            isRetargeting = hasTicked = false
        }

        const retarget = (from: number, velocity: number) => {
            generator?.retarget
                ? generator.retarget([from, target], velocity)
                : (generator = makeGenerator({
                      // Read now: a new spring takes the latest options
                      ...options,
                      duration: options.duration && options.duration * 1000,
                      keyframes: [from, target],
                      velocity,
                  }))
        }

        const tick = (timestamp: number) => {
            // A driver may tick once more after it was stopped.
            if (!generator) return
            let elapsed = timestamp - startedAt
            // A new target takes over from the position and velocity now.
            if (isRetargeting) {
                retarget(
                    generator!.next(elapsed).value,
                    generator!.velocity
                        ? generator!.velocity(elapsed)
                        : value.getVelocity()
                )
                value.notify_("animationStart")
                startedAt = timestamp
                elapsed = 0
                isRetargeting = false
            }
            hasTicked = true
            const state = generator!.next(elapsed)
            set((unit === undefined ? state.value : state.value + unit) as V)
            if (state.done) {
                const done = complete
                end()
                done?.()
            }
        }

        const effect = (v: V, setter: (v: V) => void) => {
            set = setter
            if (skip) {
                skip = false
                return value.jump(v)
            }
            target = parseFloat(v as string)
            unit =
                typeof v === "string" ? v.replace(numberPrefix, "") : undefined
            if (!complete) {
                value.start((onComplete) => {
                    complete = onComplete
                    const finished = new Promise<void>((r) => (resolveRun = r))
                    return {
                        stop: end,
                        cancel: end,
                        finished,
                        then: (resolve: any, reject: any) =>
                            finished.then(resolve, reject),
                    } as unknown as AnimationPlaybackControls
                })
            }
            if (!running) (running = driver(tick)).start()
            if (hasTicked) {
                isRetargeting = true
            } else {
                // Not yet shown: start (again) from the value as it is.
                generator = undefined
                retarget(parseFloat(value.get() as string), value.getVelocity())
                startedAt = running.now()
            }
        }

        value.attach(effect, end)

        let unsubscribeSource: VoidFunction | undefined
        const detach = () => {
            unsubscribeSource?.()
            unsubscribeDestroy()
            complete ? value.stop() : end()
            if (value.passiveEffect_ === effect) {
                value.passiveEffect_ = value.stopPassiveEffect_ = undefined
            }
        }
        const unsubscribeDestroy = value.on("destroy", detach)

        if (isMotionValue(source)) {
            unsubscribeSource = source.on("change", (v) => value.set(v))
            // Catch up with a source that changed before attaching.
            const latest = source.get()
            latest !== value.get() && value.set(latest)
        }

        return detach
    }

const springGenerator: MakeGenerator = (options) => spring(options)

/**
 * Follows with a spring, whatever the options' `type`.
 */
export const attachSpring = /* @__PURE__ */ createFollow(springGenerator)

/**
 * Follows with the options' `type` of animation (default: spring).
 */
export const attachFollow = /* @__PURE__ */ createFollow((options) =>
    getGenerator(options.type || "spring")(options)
)

const createFollowValue =
    (attach: ReturnType<typeof createFollow>) =>
    <V extends string | number>(
        source: FollowSource<V>,
        options?: FollowValueOptions
    ): MotionValue<V> => {
        const value = motionValue<V>(
            isMotionValue(source) ? source.get() : (source as V)
        )
        attach(value, source, options)
        return value
    }

/**
 * A motion value that animates to each new value (or to `source`'s value)
 * with the transition in `options`.
 */
export const followValue = /* @__PURE__ */ createFollowValue(attachFollow)

/**
 * A motion value that springs to each new value (or to `source`'s value).
 */
export const springValue = /* @__PURE__ */ createFollowValue(attachSpring)
