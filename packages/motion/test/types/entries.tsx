/**
 * Strict user code across the entries: typed proxies and tags, animate
 * overloads, callback inference and widened value types. Compiles against
 * Motion 15's types too.
 */
import * as React from "react"
import {
    animate,
    m,
    motion,
    motionValue,
    stagger,
    useMotionValue,
    useSpring,
    type AnimationPlaybackControls,
    type AnimationSequence,
    type HTMLMotionProps,
    type MotionValue,
    type SVGMotionProps,
    type Transition,
} from "motion/react"
import * as client from "motion/react-client"
import * as mTags from "motion/react-m"
import { animate as animateMini } from "motion/mini"
import { motion as motionSync } from "motion/react-sync"
import { useAnimate as useAnimateMini } from "motion/react-mini"
import {
    animate as animateVanilla,
    motionValue as vanillaMotionValue,
    spring,
    type DynamicOption,
} from "motion"

type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B
    ? 1
    : 2
    ? true
    : false
const assert = <T extends true>(_?: T) => {}

// Widened value types
const n = motionValue(0)
n.set(5)
assert<Equals<typeof n, MotionValue<number>>>()
const s = motionValue("0px")
s.set("5px")
assert<Equals<typeof s, MotionValue<string>>>()
const vn = vanillaMotionValue(1)
vn.set(2)

export function Values() {
    const a = useSpring(0)
    a.set(5)
    assert<Equals<typeof a, MotionValue<number>>>()
    const b = useSpring("0px")
    b.set("5px")
    assert<Equals<typeof b, MotionValue<string>>>()
    const c = useMotionValue(0)
    c.set(1)
    assert<Equals<typeof c, MotionValue<number>>>()
    const d = useSpring(c, { stiffness: 100 })
    assert<Equals<typeof d, MotionValue<number>>>()
    return null
}

// Tags and proxies are typed: wrong props are errors, handlers are inferred
export const Tags = () => (
    <>
        <client.div animate={{ x: 1 }} onTap={(e, info) => info.point.x} />
        <client.svg viewBox="0 0 1 1">
            <client.circle cx={1} animate={{ cx: 2 }} />
        </client.svg>
        <mTags.div
            whileHover={{ scale: 1.1 }}
            onHoverStart={(e) => e.clientX}
        />
        <m.span animate="a" onAnimationComplete={(def) => def} />
        <motionSync.div drag onDrag={(e, info) => info.offset.x} />
        <motion.a href="/" whileFocus={{ opacity: 1 }} />
        <motion.input value="a" onChange={(e) => e.target.value} />
        <motion.div
            whileInView={{ opacity: 1 }}
            onViewportEnter={(entry) => entry?.isIntersecting}
            onAnimationStart={(def) => def}
            onPanStart={(e, info) => info.velocity.x}
            onHoverEnd={(e, info) => info.point.y}
            onTapStart={(e, info) => info.point.x}
            onTapCancel={(e, info) => info.point.x}
            onDragStart={(e, info) => info.point.x}
            onDirectionLock={(axis) => axis === "x"}
            onUpdate={(latest) => latest.x}
        />
        {/* @ts-expect-error not a prop of client.div */}
        <client.div notAProp />
        {/* @ts-expect-error not a prop of m.div */}
        <mTags.div notAProp />
        {/* @ts-expect-error not a prop of m.div */}
        <m.div notAProp />
        {/* @ts-expect-error href is not a div prop */}
        <motion.div href="/" />
    </>
)

// motion.create
const Box = React.forwardRef<HTMLDivElement, { size: number }>((p, r) => (
    <div ref={r} style={{ width: p.size }} />
))
const MotionBox = motion.create(Box)
const MBox = m.create(Box)
const MotionDiv = motion.create("div")
export const Created = () => (
    <>
        <MotionBox size={1} animate={{ x: 1 }} onTap={(e, info) => info} />
        <MBox size={1} />
        <MotionDiv animate={{ opacity: 1 }} />
        {/* @ts-expect-error size is a number */}
        <MotionBox size="1" />
    </>
)

// A component that forwards motion props (Motion+ AnimateNumber pattern)
export const Forwarded = React.forwardRef<
    HTMLSpanElement,
    HTMLMotionProps<"span"> & { value: number }
>(({ value, ...props }, ref) => (
    <motion.span ref={ref} {...props}>
        {value}
    </motion.span>
))
export const Circle = (props: SVGMotionProps<SVGCircleElement>) => (
    <motion.circle {...props} />
)

// animate overloads
declare const el: HTMLElement
declare const els: NodeListOf<Element>
const mv = motionValue(0)
const smv = motionValue("0px")
export function run() {
    const c1 = animate(el, { x: 100, opacity: [0, 1] }, { duration: 1 })
    const c2: AnimationPlaybackControls = c1
    animate(els, { scale: 2 }, { delay: stagger(0.1, { from: "center" }) })
    animate("li", { opacity: 1 }, { delay: (i, total) => i / total })
    animate(mv, 100, { onUpdate: (v) => v.toFixed(), onComplete: () => {} })
    animate(mv, [0, 100], { type: "spring", bounce: 0.2 })
    animate(smv, "10px", { onUpdate: (v) => v.toUpperCase() })
    animate(0, 100, { onUpdate: (v) => v.toFixed() })
    animate("#fff", "#000", { onUpdate: (v) => v.toUpperCase(), duration: 1 })
    animate({ x: 0 }, { x: 100 }, { onUpdate: (latest) => latest.x })
    const seq: AnimationSequence = [
        ["li", { x: 1 }, { at: "<" }],
        [mv, 50],
        "label",
        [el, { opacity: 0 }, { duration: 0.5, at: "label" }],
    ]
    animate(seq, { repeat: 1, defaultTransition: { duration: 0.2 } })
    animateVanilla(el, { x: 1 }, { type: spring, visualDuration: 0.3 })
    animateMini(el, { opacity: 1 }, { duration: 1 })
    c1.then(() => {})
    c1.time = 1
    // @ts-expect-error ease is not a number
    animate(el, { x: 1 }, { ease: 1 })
    // @ts-expect-error onUpdate gets a number
    animate(0, 1, { onUpdate: (v: string) => v })
}

// Transition delay accepts a function (DynamicOption) for animate
const delay: DynamicOption<number> = stagger(0.1)
export const t: Transition = {
    duration: 1,
    ease: "easeOut",
    repeatType: "mirror",
}
// @ts-expect-error ease name typo
export const bad: Transition = { ease: "easeOutt" }
animate("div", { x: 1 }, { delay })

export function MiniHook() {
    const [scope, run] = useAnimateMini<HTMLDivElement>()
    React.useEffect(() => {
        run(scope.current, { opacity: 1 }, { duration: 1 })
    }, [])
    return <div ref={scope} />
}
