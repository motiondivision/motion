/**
 * Motion+ type contract (S50 A.20, B.13, C.1 to C.20): compiled by
 * `yarn typecheck` (tsconfig.json in this folder), never run.
 */
import { createElement, Fragment } from "react"
import {
    addStyleValue,
    animate,
    AnimationOptions,
    AnimationPlaybackControls,
    ElementOrSelector,
    GroupAnimation,
    HTMLVisualElement,
    JSAnimation,
    LayoutAnimationBuilder,
    MotionScope,
    MotionValue,
    NativeAnimation,
    NativeAnimationWrapper,
    parseAnimateLayoutArgs,
    scopeMotion,
    setDragLock,
    spring,
    stagger,
    Target,
    TargetAndTransition,
    Transition,
    ValueAnimationTransition,
    VisualElement,
} from "motion"
import { animate as animateMini } from "motion/mini"
import {
    AnimatePresenceProps,
    AnimationOptions as ReactAnimationOptions,
    HTMLElements,
    HTMLMotionProps,
    invariant,
    motion,
    MotionConfigProps,
    MotionProps,
    MotionStyle,
    PanInfo,
    Point,
    PresenceContextProps,
    SpringOptions,
    Variants,
} from "motion/react"

type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B
    ? 1
    : 2
    ? true
    : false
const assert = <T extends true>(_?: T) => {}

// A.1 AnimatePresenceProps["mode"]
assert<
    Equals<
        NonNullable<AnimatePresenceProps["mode"]>,
        "sync" | "wait" | "popLayout"
    >
>()

// A.20 AnimationPlaybackControls is satisfied by every animation class
declare const nativeAnimation: Animation
const controls: AnimationPlaybackControls[] = [
    new JSAnimation({ keyframes: [0, 1], duration: 100 }),
    new NativeAnimation({
        element: document.documentElement,
        name: "opacity",
        pseudoElement: "::view-transition-new(a)",
        keyframes: [0, 1],
    } as any),
    new NativeAnimationWrapper(nativeAnimation),
    new GroupAnimation([]),
]
controls[0].time = controls[0].time + 1
controls[0].stop()
controls[0].cancel()
controls[0].finished.then(() => {})

// C.7 JSAnimation options as Gallery and Carousel pass them
const transition: ValueAnimationTransition<number> = {
    type: "inertia",
    velocity: 100,
    power: 0.8,
    timeConstant: 750,
    bounceStiffness: 200,
    bounceDamping: 40,
    min: 0,
    max: 100,
    modifyTarget: (v: number) => v,
    restDelta: 0.5,
    onUpdate: (latest: number) => latest,
    onComplete: () => {},
}
new JSAnimation<number>({ keyframes: [0, 1], ...transition })
const carousel: Transition = { type: "spring", stiffness: 80, damping: 10 }
new JSAnimation({ keyframes: [0, 1], ...carousel, velocity: 0 }).then(() => {})
const noDelay: Omit<ValueAnimationTransition, "delay"> = { duration: 0.3 }
void noDelay

// A.20 Transition: delay typed number, stagger assigned with a cast
const curtains: Transition = {
    duration: 0.5,
    ease: [0.76, 0, 0.24, 1],
    delay: stagger(0.1) as unknown as number,
}
animateMini(document.body, { opacity: [0, 1] }, curtains)
const perValue: MotionConfigProps["transition"] = {
    opacity: { duration: 1, ease: (t: number) => t },
    y: { type: "spring", duration: 1, bounce: 0 },
}
void perValue
const reactOptions: ReactAnimationOptions = perValue as ReactAnimationOptions
animate(document.body, { y: [10, 0] }, reactOptions)
const layoutOptions: AnimationOptions = { duration: 1 }
void layoutOptions

// A.20 Target / TargetAndTransition
const target: Target = { opacity: 1, x: [0, 100] }
const tt: TargetAndTransition = { ...target, transition: { duration: 0.3 } }
void tt

// A.16 spring generator: velocity() (S50 §36)
const generator = spring({ keyframes: [0, 1], stiffness: 100 })
generator.next(16).value.toFixed()

// C.1/C.2 subclassing HTMLVisualElement, bind as a class field
class CanvasVisualElement extends HTMLVisualElement {
    constructor() {
        super({
            props: { onUpdate: () => {} },
            presenceContext: null,
            visualState: {
                latestValues: {},
                renderState: {
                    transform: {},
                    transformOrigin: {},
                    style: {},
                    vars: {},
                },
            },
        } as any)
    }
    addValue(key: string, value: MotionValue) {
        value.owner = this as any
        super.addValue(key, value)
    }
    readValueFromInstance(instance: HTMLElement, key: string) {
        return super.readValueFromInstance(instance, key)
    }
    bind: typeof addStyleValue = (element, node, key, value) =>
        addStyleValue(element, node, key, value)
}
const ve: VisualElement = new CanvasVisualElement()
ve.latestValues.x
ve.values.forEach((value: MotionValue, key: string) => value.get() + key)
ve.getValue("x")?.get()
ve.getProps().transition
ve.presenceContext
ve.update?.(ve.getProps(), ve.presenceContext)
ve.scheduleRender()
ve.measureViewportBox().x.min
ve.mount(document.body)
ve.unmount()

// C.6 MotionValue internals
declare const v: MotionValue<number>
v.start((done) => new JSAnimation({ keyframes: [0, 1], onComplete: done }))
v.attach(
    (latest, set) => set(latest),
    () => {}
)
v.animation?.liveValue?.()
v.prev
v.isAnimating()
v.getVelocity()

// C.11 setDragLock
const release: (() => void) | false | null = setDragLock("x")
release && release()

// C.15 animateLayout pieces
const { scope, updateDom, defaultOptions } = parseAnimateLayoutArgs(() => {}, {
    duration: 0.3,
})
const builder = new LayoutAnimationBuilder(scope, updateDom, defaultOptions)
builder.shared("id", { duration: 0.2 })
const selector: ElementOrSelector = ".a"
void selector

// C.18 MotionScope
const motionScope: MotionScope = scopeMotion(() => {})
motionScope.cancel()

// C.19 PresenceContextProps
const presence: PresenceContextProps = {
    id: "",
    initial: false,
    isPresent: true,
    register: () => () => {},
    keepValuesOnRemount: true,
}
void presence

// B.1 invariant asserts
declare const maybe: string | undefined
invariant(!!maybe, "x")

// A.4 / B.13 React types
type TagProps<T extends keyof HTMLElements = "div"> = HTMLMotionProps<T>
const liProps: Omit<TagProps<"li">, "children"> = { transition: {} }
liProps.variants
liProps.style
const style: MotionStyle = { x: v, y: 10 }
const variants: MotionProps["variants"] = {} as Variants
void style
void variants
const pan: PanInfo = {
    point: { x: 0, y: 0 },
    delta: { x: 0, y: 0 },
    offset: { x: 0, y: 0 },
    velocity: { x: 0, y: 0 },
}
const point: Point = pan.velocity
void point
const springOptions: SpringOptions = {
    stiffness: 1,
    damping: 1,
    mass: 1,
    bounce: 0,
    visualDuration: 0.3,
    restDelta: 0.01,
    restSpeed: 0.01,
}
void springOptions
const Frag = motion.create(Fragment)
const tag: keyof HTMLElements = "h1"
const Tag = motion[tag] || motion.span
createElement(Frag, { initial: "hidden", animate: "visible" })
createElement(Tag, { _dragX: v, drag: "x" } as any)
