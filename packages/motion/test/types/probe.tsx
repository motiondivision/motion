// The evaluation's user-code probe (/tmp/eval/probes/probe.tsx). Two lines
// differ: `then` is read from animate()'s return (Motion 15's
// AnimationPlaybackControls has no `then`) and pathOffset/pathSpacing are
// styles (Motion 15's SVG props don't include them).
import * as React from "react"
import { useRef } from "react"
import {
  motion, m, useSpring, useMotionValue, useTransform, Variants, MotionProps, HTMLMotionProps, SVGMotionProps,
  AnimatePresence, useAnimate, animate, useScroll, MotionValue, useMotionTemplate, LayoutGroup, Reorder,
  useDragControls, useInView, stagger, useAnimationControls, useMotionValueEvent, useVelocity, useTime,
  MotionConfig, LazyMotion, domAnimation, domMax, Transition, TargetAndTransition, PanInfo, useReducedMotion,
  usePresence, useIsPresent, useCycle, useAnimationFrame, useWillChange, motionValue, MotionStyle,
  useDomEvent, useInstantLayoutTransition, useResetProjection, animateMini, AnimationPlaybackControls, Easing,
  cubicBezier, spring, useReducedMotionConfig, MotionGlobalConfig,
} from "motion/react"
import type { EasingDefinition, UseScrollOptions, UseInViewOptions, VariantLabels, ForwardRefComponent, Cycle, RepeatType, DragElastic, EventInfo, BezierDefinition, Box } from "motion/react"
import { animate as animateVanilla, scroll, inView, hover, press, resize, transform, mix, frame, cancelFrame, steps, wrap, styleEffect, animateView } from "motion"

export function App() {
  const ref = useRef<HTMLDivElement>(null)
  const s = useSpring(0); s.set(5)
  const s2 = useSpring("0px"); s2.set("5px")
  const s3 = useSpring(0, { stiffness: 100, damping: 10 })
  const x = useMotionValue(0); x.set(5)
  const sx = useSpring(x)
  const y = useTransform(x, [0, 1], ["0%", "100%"])
  const y2: MotionValue<string> = y
  const z = useTransform(() => x.get() * 2)
  const z2: MotionValue<number> = z
  const w = useTransform([x, s], ([a, b]: number[]) => a + b)
  const t = useMotionTemplate`translateX(${x}px)`
  const vel = useVelocity(x)
  const time = useTime()
  const v: Variants = { a: { x: 0, transition: { type: "spring", when: "beforeChildren", staggerChildren: 0.1 } }, b: (i: number) => ({ x: i }) }
  const C = motion.create("div")
  const MyComp = React.forwardRef<HTMLDivElement, { a: number }>((p, r) => <div ref={r} />)
  const MC = motion.create(MyComp)
  const [scope, anim] = useAnimate<HTMLDivElement>()
  const controls = useAnimationControls()
  const drag = useDragControls()
  const inV = useInView(ref, { once: true, margin: "0px 0px -100px 0px", amount: 0.5 })
  const { scrollYProgress, scrollY } = useScroll({ target: ref, offset: ["start end", "end start"] })
  const [isPresent, safeToRemove] = usePresence()
  const [c, cycle] = useCycle(0, 1, 2)
  const rm: boolean | null = useReducedMotion()
  useAnimationFrame((time, delta) => {})
  useMotionValueEvent(x, "change", (latest) => latest.toFixed())
  useMotionValueEvent(x, "animationComplete", () => {})
  React.useEffect(() => {
    anim(scope.current, { x: 1 }, { duration: 1 })
    anim("li", { opacity: 1 }, { delay: stagger(0.1) })
    controls.start("a")
    controls.start({ x: 10, transition: { duration: 2 } })
    const a = animate(0, 100, { onUpdate: (v) => v.toFixed(), ease: "easeOut" })
    const ac: AnimationPlaybackControls = a
    a.then(() => {})
    a.speed = 2; a.time = 0.5; a.pause(); a.play(); a.complete(); a.cancel(); a.stop()
    animate([["a", { x: 1 }], ["b", { y: 1 }, { at: "<" }], [x, 100, { duration: 1 }]], { repeat: 1 })
    animate(x, 100, { type: "spring", bounce: 0.3, visualDuration: 0.5 })
    animate("div", { x: [0, 100], backgroundColor: "#f00" }, { duration: 1, times: [0, 1], repeat: Infinity, repeatType: "mirror" })
    scroll((p: number) => {}, { axis: "x" })
    scroll(animate("div", { opacity: 1 }))
    inView("div", (el) => () => {})
    hover("div", (el) => () => {})
    press("div", (el) => (e, info) => {})
    resize((size) => {})
    frame.read(() => {}, true)
    const tr = transform([0, 1], ["#f00", "#00f"]); tr(0.5)
    const easeDef: EasingDefinition = [0, 0, 1, 1]
    styleEffect(document.body, { opacity: x })
  }, [])
  const tween: Transition = { type: "tween", ease: [0.1, 0.2, 0.3, 0.4], duration: 1 }
  const props: HTMLMotionProps<"div"> = { animate: { x: 1 }, onAnimationComplete: (def) => {} }
  const style: MotionStyle = { x, y, opacity: 0.5, "--foo": 1 } as MotionStyle
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.3 }} nonce="abc">
      <LazyMotion features={domAnimation} strict>
        <m.div animate={{ x: 1 }} />
      </LazyMotion>
      <LayoutGroup id="g">
        <AnimatePresence mode="popLayout" initial={false} custom={1} onExitComplete={() => {}} propagate>
          {inV && <motion.div key="a" exit={{ opacity: 0 }} />}
        </AnimatePresence>
      </LayoutGroup>
      <MC a={1} animate={{ x: 1 }} />
      <C animate={{ x: 1 }} />
      <motion.div ref={ref} initial={false} animate="a" variants={v} custom={1} whileHover={{ scale: 1.1 }} whileTap="b" whileInView={{ opacity: 1 }} viewport={{ once: true, amount: "some" }}
        transition={tween} style={{ x, y, z: 0, opacity: 0.5, rotate: t }} onAnimationStart={() => {}} onAnimationComplete={(def) => {}}
        drag="x" dragConstraints={{ left: 0, right: 100 }} dragElastic={0.2} dragMomentum={false} dragTransition={{ bounceStiffness: 600 }} dragControls={drag} dragListener={false}
        onDragEnd={(e, info: PanInfo) => info.velocity.x} layout="position" layoutId="a" layoutDependency={1} layoutScroll onLayoutAnimationComplete={() => {}}
        onPan={(e, info) => info.point.x} onHoverStart={(e) => {}} onTap={(e, info) => info.point} onUpdate={(latest) => {}} />
      <motion.svg viewBox="0 0 10 10"><motion.path pathLength={0.5} style={{ pathOffset: 0, pathSpacing: 1 }} d="M0 0" initial={{ pathLength: 0 }} animate={{ pathLength: 1, d: "M1 1" }} /><motion.circle cx={5} animate={{ cx: 10, attrX: 5 }} /></motion.svg>
      <Reorder.Group axis="y" values={[1, 2]} onReorder={() => {}} as="ul"><Reorder.Item value={1} dragListener={false} /></Reorder.Group>
      <motion.button type="submit" disabled whileFocus={{ scale: 1 }} />
      <motion.input value="a" onChange={() => {}} />
    </MotionConfig>
  )
}
