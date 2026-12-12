/**
 * Every value name Motion+ imports exists on the entry it imports it from,
 * and names shared by `motion` and `motion/react` are the same objects.
 */
import * as motion from "motion"
import * as mini from "motion/mini"
import * as react from "motion/react"

const fromReact = [
    "AnimatePresence",
    "JSAnimation",
    "LayoutGroup",
    "MotionConfig",
    "MotionConfigContext",
    "MotionValue",
    "PresenceChild",
    "PresenceContext",
    "animate",
    "clamp",
    "easeOut",
    "frame",
    "invariant",
    "isHTMLElement",
    "mix",
    "motion",
    "motionValue",
    "noop",
    "pipe",
    "resize",
    "resolveTransition",
    "useAnimationFrame",
    "useComposedRefs",
    "useInView",
    "useIsPresent",
    "useIsomorphicLayoutEffect",
    "useMotionValue",
    "useMotionValueEvent",
    "usePageInView",
    "usePresence",
    "useReducedMotion",
    "useSpring",
    "useTransform",
    "warnOnce",
    "wrap",
    // Used by Motion+ tests only
    "isDragActive",
    "stagger",
]

const fromMotion = [
    "GroupAnimation",
    "HTMLVisualElement",
    "JSAnimation",
    "LayoutAnimationBuilder",
    "MotionGlobalConfig",
    "MotionValue",
    "NativeAnimation",
    "NativeAnimationWrapper",
    "SubscriptionManager",
    "addStyleValue",
    "addToScope",
    "adoptElement",
    "animate",
    "animateMotionValue",
    "anticipate",
    "applyGeneratorOptions",
    "backIn",
    "backInOut",
    "backOut",
    "cancelFrame",
    "circIn",
    "circInOut",
    "circOut",
    "clamp",
    "delay",
    "easingDefinitionToFunction",
    "elementDragControls",
    "flushKeyframeResolvers",
    "frame",
    "frameData",
    "getValueTransition",
    "getViewAnimationLayerInfo",
    "getViewAnimations",
    "inView",
    "interpolate",
    "invariant",
    "isMotionValue",
    "mapEasingToNativeEasing",
    "mixNumber",
    "motionValue",
    "noop",
    "parseAnimateLayoutArgs",
    "resize",
    "resolveElements",
    "scopeMotion",
    "secondsToMilliseconds",
    "setDragLock",
    "spring",
    "stagger",
    "styleEffect",
    "time",
    "transformProps",
    "visualElementStore",
    "warnOnce",
    "warning",
    "wrap",
    // Used by Motion+ tests only
    "hover",
    "processFrame",
]

describe("Motion+ imports", () => {
    test.each(fromReact)("motion/react exports %s", (name) => {
        expect((react as any)[name]).toBeDefined()
    })

    test.each(fromMotion)("motion exports %s", (name) => {
        expect((motion as any)[name]).toBeDefined()
    })

    test("motion/mini exports animate", () => {
        expect(typeof mini.animate).toBe("function")
    })

    test("names in both entries are the same objects (one copy of Motion)", () => {
        const shared = fromReact.filter(
            (name) => name in motion && name !== "delay"
        )
        expect(shared.length).toBeGreaterThan(15)
        for (const name of shared) {
            expect([name, (react as any)[name]]).toEqual([
                name,
                (motion as any)[name],
            ])
        }
        expect(react.MotionGlobalConfig).toBe(motion.MotionGlobalConfig)
        expect(react.visualElementStore).toBe(motion.visualElementStore)
        expect(react.frameData).toBe(motion.frameData)
    })

    test("isMotionValue holds for values from either entry (#8)", () => {
        expect(motion.isMotionValue(react.motionValue(0))).toBe(true)
        expect(react.isMotionValue(motion.motionValue(0))).toBe(true)
        expect(motion.isMotionValue({ get() {} })).toBe(false)
        expect(motion.isMotionValue(undefined)).toBe(false)
        expect(motion.isMotionValue(null)).toBe(false)
        expect(motion.isMotionValue(1)).toBe(false)
        expect(motion.isMotionValue("a")).toBe(false)
        expect(motion.isMotionValue([])).toBe(false)
    })
})
