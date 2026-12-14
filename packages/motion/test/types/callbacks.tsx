/**
 * Callback parameters are inferred under strict (no implicit any).
 * Compiles against Motion 15's types too.
 */
import {
    useAnimationFrame,
    useMotionValueEvent,
    useMotionValue,
    useTransform,
    useScroll,
    useInView,
    usePresence,
    useCycle,
    useAnimate,
    useDragControls,
    useTime,
    useVelocity,
    useMotionTemplate,
    AnimatePresence,
    Reorder,
    motion,
    LazyMotion,
    domAnimation,
    useReducedMotion,
    MotionConfig,
} from "motion/react"
import {
    animate,
    scroll,
    inView,
    hover,
    press,
    resize,
    frame,
    cancelFrame,
    transform,
    motionValue,
    stagger,
    delay,
    interpolate,
    mix,
    styleEffect,
    animateView,
    scrollInfo,
    time,
    frameData,
    pipe,
    wrap,
} from "motion"
export function C() {
    const x = useMotionValue(0)
    useAnimationFrame((t, d) => t + d)
    useMotionValueEvent(x, "change", (v) => v + 1)
    useMotionValueEvent(x, "animationStart", () => {})
    const y = useTransform(x, (v) => v * 2)
    const z = useTransform([x, y], ([a, b]) => (a as number) + (b as number))
    const q = useTransform(() => x.get())
    const [c, cycle] = useCycle("a", "b")
    cycle()
    const [scope, anim] = useAnimate<HTMLDivElement>()
    return (
        <Reorder.Group values={[1]} onReorder={(v) => v.length}>
            <MotionConfig transformPagePoint={(p) => p}>
                <AnimatePresence onExitComplete={() => {}} />
            </MotionConfig>
        </Reorder.Group>
    )
}
scroll((p, info) => p + info.y.progress)
inView("a", (el, entry) => () => entry.isIntersecting)
hover("a", (el, ev) => (e) => {})
press("a", (el, ev) => (e, info) => info.success)
resize((size) => size.width)
frame.update((data) => data.delta)
frame.render(({ timestamp, delta }) => timestamp + delta, true)
delay((overshoot) => overshoot, 1)
const mv = motionValue(0)
mv.on("change", (v) => v.toFixed())
mv.on("animationComplete", () => {})
animate(mv, 1, { onComplete: () => {}, onPlay: () => {}, onStop: () => {} })
animateView(() => {}).new({ opacity: 1 })
scrollInfo((info) => info.y.current)
