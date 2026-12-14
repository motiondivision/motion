/**
 * Common patterns from docs and apps, under strict. Compiles against
 * Motion 15's types too.
 */
import * as React from "react"
import { useRef, useState } from "react"
import {
    motion,
    AnimatePresence,
    Reorder,
    useAnimate,
    useAnimationControls,
    useMotionValue,
    useMotionValueEvent,
    useScroll,
    useTransform,
    useSpring,
    animate,
    stagger,
    MotionConfig,
    LayoutGroup,
    useInView,
    useDragControls,
    type Variants,
    type HTMLMotionProps,
    type PanInfo,
    type Transition,
    type MotionValue,
} from "motion/react"
import * as mc from "motion/react-client"
import {
    inView,
    scroll,
    hover,
    press,
    animate as vanillaAnimate,
    spring,
} from "motion"

const Link = (p: { href: string; children?: React.ReactNode }) => (
    <a href={p.href}>{p.children}</a>
)
const MotionLink = motion.create(Link)
const Button = (props: HTMLMotionProps<"button">) => (
    <motion.button whileTap={{ scale: 0.95 }} {...props} />
)

const variants: Variants = {
    hidden: { opacity: 0, y: 20 },
    visible: (i: number) => ({
        opacity: 1,
        y: 0,
        transition: {
            delay: i * 0.1,
            type: "spring",
            stiffness: 300,
            damping: 24,
        },
    }),
    exit: { opacity: 0, transition: { duration: 0.2, ease: "easeIn" } },
}

export function App() {
    const ref = useRef<HTMLDivElement>(null)
    const [items, setItems] = useState([1, 2, 3])
    const x = useMotionValue(0)
    const { scrollYProgress } = useScroll({
        target: ref,
        offset: ["start end", "end start"],
    })
    const y = useTransform(scrollYProgress, [0, 1], [0, 100])
    const opacity = useTransform(scrollYProgress, [0, 0.5, 1], [0, 1, 0])
    const scaleX = useSpring(scrollYProgress, {
        stiffness: 100,
        damping: 30,
        restDelta: 0.001,
    })
    const bg = useTransform(x, [-100, 0, 100], ["#f00", "#fff", "#0f0"])
    const controls = useAnimationControls()
    const dragControls = useDragControls()
    const [scope, animateScope] = useAnimate()
    const isInView = useInView(ref, { once: true })
    const [count, setCount] = useState(0)
    const mv = useMotionValue(0)
    useMotionValueEvent(scrollYProgress, "change", (latest) =>
        latest.toFixed(2)
    )
    React.useEffect(() => {
        controls.start((i: number) => ({
            opacity: 1,
            transition: { delay: i * 0.3 },
        }))
        controls.start("visible")
        const c = animate(mv, 100, {
            duration: 2,
            onUpdate: (latest) => setCount(Math.round(latest)),
        })
        animate(
            ".box",
            { "--color": "red", rotate: 360 },
            { duration: 1, repeat: Infinity, ease: "linear" }
        )
        animate([
            [".a", { x: 100 }, { duration: 1, at: "+0.5" }],
            [".b", { opacity: 0 }, { at: "<" }],
        ])
        animate(
            scope.current,
            { x: [0, 100, 0] },
            { times: [0, 0.5, 1], ease: ["easeIn", "easeOut"] }
        )
        animateScope(
            "li",
            { opacity: 1 },
            { delay: stagger(0.05, { startDelay: 0.2 }) }
        )
        vanillaAnimate("div", { x: 100 }, { type: spring, bounce: 0.25 })
        mv.on("change", (v) => v.toFixed())
        const stop = inView(
            ".el",
            (element, entry) => {
                animate(element, { opacity: 1 })
                return () => {}
            },
            { amount: 0.5 }
        )
        scroll(animate(".progress", { scaleX: [0, 1] }), {
            target: document.body,
        })
        hover(".h", (el, e) => {
            return (e2) => {}
        })
        press(".p", (el) => (e, info) => info.success)
        return () => {
            c.stop()
            stop()
        }
    }, [])
    const t: Transition = {
        x: { type: "spring", stiffness: 200 },
        opacity: { duration: 0.2 },
        default: { ease: "linear" },
    }
    return (
        <MotionConfig
            transition={{ type: "spring", bounce: 0 }}
            reducedMotion="user"
        >
            <motion.div
                ref={ref}
                style={{
                    x,
                    y,
                    opacity,
                    backgroundColor: bg,
                    scaleX,
                    originX: 0,
                }}
                drag="x"
                dragConstraints={ref}
                dragElastic={0.1}
                dragControls={dragControls}
                dragListener={false}
                onDrag={(e, info: PanInfo) => info.offset.x}
                onDragEnd={(event, info) => {
                    if (info.offset.x > 100) setItems([])
                }}
            />
            <motion.div
                layout
                transition={{ layout: { duration: 0.3 }, duration: 0.2 }}
            />
            <motion.div
                animate={{
                    x: [0, 100, 0],
                    transition: {
                        times: [0, 0.2, 1],
                        repeat: Infinity,
                        repeatDelay: 1,
                    },
                }}
            />
            <motion.div
                animate={controls}
                custom={1}
                variants={variants}
                initial="hidden"
                exit="exit"
                whileHover="hover"
                whileTap={{ scale: 0.9 }}
                transition={t}
            />
            <motion.div
                initial={{ opacity: 0 }}
                whileInView={{ opacity: 1 }}
                viewport={{ once: true, margin: "-100px" }}
                onViewportEnter={() => {}}
            />
            <motion.div
                animate={{
                    backgroundColor: isInView ? "#f00" : "#00f",
                    boxShadow: "0 0 10px #000",
                    filter: "blur(2px)",
                    clipPath: "inset(0 0 0 0)",
                }}
                transition={{ delay: 0.2, ease: [0.17, 0.67, 0.83, 0.67] }}
            />
            <motion.svg viewBox="0 0 100 100">
                <motion.path
                    d="M0 0L100 100"
                    style={{ pathLength: scrollYProgress }}
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1, pathOffset: 0.2 }}
                />
                <motion.circle cx={50} cy={50} r={mv} />
            </motion.svg>
            <AnimatePresence
                mode="wait"
                initial={false}
                onExitComplete={() => {}}
            >
                {items.map((i) => (
                    <motion.li
                        key={i}
                        layout
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0 }}
                    />
                ))}
            </AnimatePresence>
            <LayoutGroup>
                <motion.div layoutId="underline" />
            </LayoutGroup>
            <Reorder.Group axis="y" values={items} onReorder={setItems}>
                {items.map((item) => (
                    <Reorder.Item
                        key={item}
                        value={item}
                        whileDrag={{ scale: 1.1 }}
                    >
                        {item}
                    </Reorder.Item>
                ))}
            </Reorder.Group>
            <MotionLink href="/" whileHover={{ scale: 1.1 }}>
                Home
            </MotionLink>
            <Button onClick={() => setCount(count + 1)} disabled>
                Click
            </Button>
            <mc.div animate={{ x: 1 }} onAnimationComplete={() => {}} />
            <motion.div>{mv}</motion.div>
            <motion.span
                animate={{ opacity: [0, 1] }}
                transition={{
                    duration: 1,
                    repeat: Infinity,
                    repeatType: "reverse",
                }}
            />
            <motion.div style={{ "--my-var": 1 } as any} />
            <motion.input
                type="range"
                onChange={(e) => e.target.value}
                whileFocus={{ outline: "2px solid" }}
            />
            <motion.div
                onHoverStart={(e) => e.clientX}
                onTap={(e, info) => info.point.x}
                onPan={(e, info) => info.delta.x}
                onAnimationStart={(def) => {}}
            />
        </MotionConfig>
    )
}
