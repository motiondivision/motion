// Ported from packages/framer-motion/src/motion/__tests__/animate-prop.test.tsx
import "../../helpers/preload-features"
import { createRef, Suspense, useRef, useState } from "react"
import { act } from "react"
import { frame, motion, MotionGlobalConfig, motionValue, stagger, useMotionValue, useMotionValueEvent, PresenceContext } from "motion/react"
import { nextFrame, stepFrames } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

/**
 * The first change subscriber is stored on the value directly and only a
 * second creates a SubscriptionManager, so count both. Private API.
 */
const countChangeSubscribers = (value: any) =>
    (value.changeSubscriber ? 1 : 0) + (value.events?.change?.getSize() ?? 0)

afterEach(() => {
    MotionGlobalConfig.useManualTiming = false
})

describe("animate prop as object", () => {
    test("animates to set prop", async () => {
        const promise = new Promise((resolve) => {
            const x = motionValue(0)
            const onComplete = () => resolve(x.get())
            const Component = () => (
                <motion.div
                    animate={{ x: 20 }}
                    style={{ x }}
                    onAnimationComplete={onComplete}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toBe(20)
    })
    test("accepts custom transition prop", async () => {
        const promise = new Promise((resolve) => {
            const x = motionValue(0)
            const Component = () => (
                <motion.div
                    animate={{ x: 20 }}
                    transition={{
                        x: { type: "tween", from: 10, ease: () => 0.5 },
                    }}
                    onUpdate={() => resolve(x.get())}
                    style={{ x }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toBe(15)
    })
    test("fires onAnimationStart when animation begins", async () => {
        const promise = new Promise((resolve) => {
            const onStart = vi.fn()
            const onComplete = () => resolve(onStart)
            const Component = () => (
                <motion.div
                    animate={{ x: 20 }}
                    transition={{ type: false }}
                    onAnimationStart={onStart}
                    onAnimationComplete={onComplete}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toBeCalledTimes(1)
    })
    test("uses transition on subsequent renders", async () => {
        const promise = new Promise((resolve) => {
            const x = motionValue(0)
            const Component = ({ animate }: any) => (
                <motion.div animate={animate} style={{ x }} />
            )
            const { rerender } = render(
                <Component animate={{ x: 10, transition: { type: false } }} />
            )
            rerender(
                <Component animate={{ x: 20, transition: { type: false } }} />
            )
            rerender(
                <Component animate={{ x: 30, transition: { type: false } }} />
            )
            requestAnimationFrame(() => resolve(x.get()))
        })
        return expect(promise).resolves.toBe(30)
    })
    test("transition accepts manual from value", async () => {
        const promise = new Promise((resolve) => {
            const output: number[] = []
            const Component = () => (
                <motion.div
                    initial={{ x: 100 }}
                    animate={{ x: 50 }}
                    transition={{ from: 0, ease: "linear" }}
                    onUpdate={(v: { x: number }) => output.push(v.x)}
                    onAnimationComplete={() => {
                        resolve(output.every((v) => v <= 50))
                    }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toBe(true)
    })
    test("uses transitionEnd on subsequent renders", async () => {
        const promise = new Promise(async (resolve) => {
            const x = motionValue(0)
            const Component = ({ animate }: any) => (
                <motion.div animate={animate} style={{ x }} />
            )
            const { rerender } = render(
                <Component
                    animate={{
                        x: 10,
                        transition: { type: false },
                        transitionEnd: { x: 100 },
                    }}
                />
            )
            rerender(
                <Component
                    animate={{
                        x: 20,
                        transition: { type: false },
                        transitionEnd: { x: 200 },
                    }}
                />
            )
            rerender(
                <Component
                    animate={{
                        x: 30,
                        transition: { type: false },
                        transitionEnd: { x: 300 },
                    }}
                />
            )

            await nextFrame()
            await nextFrame()

            resolve(x.get())
        })
        return expect(promise).resolves.toBe(300)
    })
    test("animates to set prop and preserves existing initial transform props", async () => {
        const promise = new Promise((resolve) => {
            const onComplete = () => {
                // Animation complete currently fires when animation is complete, before the actual render
                setTimeout(() => resolve(container.firstChild as any), 20)
            }
            const { container, rerender } = render(
                <motion.div
                    initial={{ scale: 0 }}
                    animate={{ x: 20 }}
                    onAnimationComplete={onComplete}
                />
            )
            rerender(
                <motion.div
                    animate={{ x: 20 }}
                    onAnimationComplete={onComplete}
                />
            )
        })
        return expect(promise).resolves.toHaveStyle(
            "transform: translateX(20px) scale(0)"
        )
    })
    test("style doesnt overwrite in subsequent renders", async () => {
        const promise = new Promise((resolve) => {
            const history: number[] = []
            const onAnimationComplete = () => {
                setTimeout(() => {
                    let styleHasOverridden = false
                    let prev = 0
                    for (let i = 0; i < history.length; i++) {
                        if (history[i] < prev) {
                            styleHasOverridden = true
                            break
                        }
                        prev = history[i]
                    }
                    resolve(styleHasOverridden)
                }, 20)
            }
            const Component = ({ rotate, onComplete }: any) => (
                <motion.div
                    animate={{ rotate: `${rotate}deg` }}
                    transition={{ duration: 0.05 }}
                    style={{ rotate: "0deg" }}
                    onUpdate={({ rotate }) =>
                        history.push(parseFloat(rotate as string))
                    }
                    onAnimationComplete={onComplete}
                />
            )
            const { rerender } = render(<Component rotate={1000} />)
            rerender(<Component rotate={1000} />)
            setTimeout(() => {
                rerender(
                    <Component rotate={1001} onComplete={onAnimationComplete} />
                )
            }, 120)
        })
        return expect(promise).resolves.toBe(false)
    })
    test("applies custom transform", async () => {
        const promise = new Promise((resolve) => {
            const resolveContainer = () => {
                requestAnimationFrame(() => {
                    resolve(container.firstChild as any)
                })
            }
            const Component = () => (
                <motion.div
                    initial={{ x: 10 }}
                    animate={{ x: 30 }}
                    transition={{ duration: 0.01 }}
                    transformTemplate={({ x }, generated) =>
                        `translateY(${x}) ${generated}`
                    }
                    onAnimationComplete={resolveContainer}
                />
            )
            const { container, rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toHaveStyle(
            "transform: translateY(30px) translateX(30px)"
        )
    })
    test("animating between none/block fires onAnimationComplete", async () => {
        const promise = new Promise((resolve) => {
            const Component = () => (
                <motion.div
                    initial={{ display: "none" }}
                    animate={{ display: "block" }}
                    transition={{ duration: 0.01 }}
                    onAnimationComplete={() => {
                        resolve(true)
                    }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toEqual(true)
    })

    test("animate display none => block immediately switches to block", async () => {
        const promise = new Promise((resolve) => {
            const Component = () => {
                const display = useMotionValue("block")
                let hasChecked = false

                return (
                    <motion.div
                        initial={{ display: "none", opacity: 0 }}
                        animate={{ display: "block", opacity: 1 }}
                        style={{ display }}
                        transition={{ duration: 0.1 }}
                        onUpdate={(latest) => {
                            if (!hasChecked) {
                                expect(latest.display).toBe("block")
                                hasChecked = true
                            }
                        }}
                        onAnimationComplete={() => {
                            resolve([hasChecked, display.get()])
                        }}
                    />
                )
            }
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toEqual([true, "block"])
    })

    test("animate display block => none switches to none on animation end", async () => {
        /**
         * Step Motion's clock: a jsdom frame landing more than 100ms after
         * the animation starts would make the first update its last.
         */
        MotionGlobalConfig.useManualTiming = true
        const display = motionValue("block")
        const updates: unknown[] = []
        const atComplete: unknown[][] = []

        render(
            <motion.div
                initial={{ display: "block", opacity: 1 }}
                animate={{ display: "none", opacity: 0 }}
                style={{ display }}
                transition={{ duration: 0.1 }}
                onUpdate={(latest) => updates.push(latest.display)}
                onAnimationComplete={() =>
                    atComplete.push([updates.length > 0, display.get()])
                }
            />
        )

        await stepFrames(200)

        expect(updates[0]).toBe("block")
        expect(atComplete).toEqual([[true, "none"]])
    })

    test("animate visibility hidden => visible immediately switches to visible", async () => {
        const promise = new Promise((resolve) => {
            const Component = () => {
                const visibility = useMotionValue("visible")
                let hasChecked = false

                return (
                    <motion.div
                        initial={{ visibility: "hidden", opacity: 0 }}
                        animate={{ visibility: "visible", opacity: 1 }}
                        style={{ visibility }}
                        transition={{ duration: 0.1 }}
                        onUpdate={(latest) => {
                            if (!hasChecked) {
                                expect(latest.visibility).toBe("visible")
                                hasChecked = true
                            }
                        }}
                        onAnimationComplete={() => {
                            resolve([hasChecked, visibility.get()])
                        }}
                    />
                )
            }
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toEqual([true, "visible"])
    })

    test("animate visibility visible => hidden switches to hidden on animation end", async () => {
        /**
         * Step Motion's clock: a jsdom frame landing more than 100ms after
         * the animation starts would make the first update its last.
         */
        MotionGlobalConfig.useManualTiming = true
        const visibility = motionValue("hidden")
        const updates: unknown[] = []
        const atComplete: unknown[][] = []

        const Component = () => (
            <motion.div
                initial={{ visibility: "visible", opacity: 1 }}
                animate={{ visibility: "hidden", opacity: 0 }}
                style={{ visibility }}
                transition={{ duration: 0.1 }}
                onUpdate={(latest) => updates.push(latest.visibility)}
                onAnimationComplete={() =>
                    atComplete.push([updates.length > 0, visibility.get()])
                }
            />
        )
        const { rerender } = render(<Component />)
        rerender(<Component />)

        await stepFrames(200)

        expect(updates[0]).toBe("visible")
        expect(atComplete).toEqual([[true, "hidden"]])
    })

    test("keyframes - accepts ease as an array", async () => {
        const promise = new Promise((resolve) => {
            const x = motionValue(0)
            const easingListener = vi.fn()
            const easing = (v: number) => {
                easingListener()
                return v
            }
            const onComplete = () => resolve(easingListener)
            const Component = () => (
                <motion.div
                    animate={{ x: [0, 1, 2] }}
                    transition={{ ease: [easing, easing], duration: 0.1 }}
                    style={{ x }}
                    onAnimationComplete={onComplete}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toHaveBeenCalled()
    })
    test("will switch from non-animatable value to animatable value", async () => {
        const promise = new Promise((resolve) => {
            const onComplete = () => resolve(container.firstChild as Element)
            const Component = () => (
                <motion.div
                    animate={{ fontWeight: 100 }}
                    style={{ fontWeight: "normal" }}
                    onAnimationComplete={onComplete}
                />
            )
            const { container, rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toHaveStyle("font-weight: 100")
    })
    test("doesn't animate no-op values", async () => {
        const promise = new Promise(async (resolve) => {
            let isAnimating = false
            const Component = () => (
                <motion.div
                    initial={{ opacity: 1, x: 0 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{
                        opacity: { duration: 2, type: "tween", velocity: 100 },
                        x: { type: "spring", velocity: 0 },
                    }}
                    onAnimationStart={() => {
                        isAnimating = true
                    }}
                    onAnimationComplete={() => {
                        isAnimating = false
                    }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)

            await nextFrame()
            await nextFrame()

            resolve(isAnimating)
        })

        return expect(promise).resolves.toBe(false)
    })
    test("doesn't animate no-op keyframes", async () => {
        const promise = new Promise(async (resolve) => {
            let isAnimating = false
            const Component = () => (
                <motion.div
                    initial={{ opacity: 1, x: 0 }}
                    animate={{ opacity: [1, 1], x: [0, 0] }}
                    transition={{
                        opacity: { duration: 2, type: "tween", velocity: 100 },
                        x: { type: "spring", velocity: 0 },
                    }}
                    onAnimationStart={() => {
                        isAnimating = true
                    }}
                    onAnimationComplete={() => {
                        isAnimating = false
                    }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)

            await nextFrame()
            await nextFrame()

            resolve(isAnimating)
        })

        return expect(promise).resolves.toBe(false)
    })
    test("does animate different keyframes", async () => {
        const promise = new Promise(async (resolve) => {
            let isAnimating = false
            const Component = () => (
                <motion.div
                    initial={{ opacity: 1, x: 0 }}
                    animate={{ opacity: [0, 1], x: [0, 1] }}
                    transition={{
                        opacity: { duration: 2, type: "tween", velocity: 100 },
                        x: { type: "spring", velocity: 0 },
                    }}
                    onAnimationStart={() => {
                        isAnimating = true
                    }}
                    onAnimationComplete={() => {
                        isAnimating = false
                    }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)

            await nextFrame()
            await nextFrame()

            resolve(isAnimating)
        })

        return expect(promise).resolves.toBe(true)
    })
    test("does animate no-op values if velocity is non-zero and animation type is spring", async () => {
        const promise = new Promise<boolean>((resolve) => {
            let isAnimating = false
            const Component = () => (
                <motion.div
                    initial={{ opacity: 1 }}
                    animate={{
                        opacity: 1,
                        transition: { type: "spring", velocity: 100 },
                    }}
                    onAnimationStart={() => {
                        isAnimating = true
                    }}
                    onAnimationComplete={() => {
                        isAnimating = false
                    }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)

            frame.postRender(() => {
                frame.postRender(() => resolve(isAnimating))
            })
        })

        return expect(promise).resolves.toBe(true)
    })
    test("doesn't animate zIndex", async () => {
        const promise = new Promise(async (resolve) => {
            const Component = () => <motion.div animate={{ zIndex: 100 }} />
            const { container, rerender } = render(<Component />)
            rerender(<Component />)

            await nextFrame()
            resolve(container.firstChild as Element)
        })
        return expect(promise).resolves.toHaveStyle("z-index: 100")
    })

    test("when value is removed from animate, animates back to value originally defined in initial prop", async () => {
        return new Promise<void>(async (resolve) => {
            const ref = createRef()

            const props: any = {
                ref,
                initial: { opacity: 0 },
                animate: { opacity: 1 },
                transition: { type: false },
            }

            const { rerender } = render(<motion.div {...props} />)

            rerender(<motion.div {...props} />)

            await nextFrame()

            expect(ref.current).toHaveStyle("opacity: 1")

            rerender(<motion.div {...props} animate={{}} />)
            rerender(<motion.div {...props} animate={{}} />)

            await nextFrame()

            expect(ref.current).toHaveStyle("opacity: 0")

            resolve()
        })
    })

    test("when value is removed from animate, animates back to value currently defined in initial prop", async () => {
        return new Promise<void>(async (resolve) => {
            const ref = createRef()

            const props: any = {
                ref,
                initial: { opacity: 0 },
                animate: { opacity: 1 },
                transition: { type: false },
            }

            const { rerender } = render(<motion.div {...props} />)

            rerender(<motion.div {...props} />)

            await nextFrame()

            expect(ref.current).toHaveStyle("opacity: 1")

            rerender(
                <motion.div
                    {...props}
                    initial={{ opacity: 0.5 }}
                    animate={{}}
                />
            )
            rerender(
                <motion.div
                    {...props}
                    initial={{ opacity: 0.5 }}
                    animate={{}}
                />
            )

            await nextFrame()

            expect(ref.current).toHaveStyle("opacity: 0.5")

            resolve()
        })
    })

    test("when value is removed from both animate and initial, perform no animation", async () => {
        return new Promise<void>(async (resolve) => {
            const ref = createRef()

            const props: any = {
                ref,
                initial: { opacity: 0 },
                animate: { opacity: 1 },
                transition: { type: false },
            }

            const { rerender } = render(<motion.div {...props} />)

            rerender(<motion.div {...props} />)

            await nextFrame()

            expect(ref.current).toHaveStyle("opacity: 1")

            rerender(<motion.div {...props} initial={{}} animate={{}} />)
            rerender(<motion.div {...props} initial={{}} animate={{}} />)

            await nextFrame()

            expect(ref.current).toHaveStyle("opacity: 1")

            resolve()
        })
    })

    test("accepts default transition prop", async () => {
        const promise = new Promise((resolve) => {
            const x = motionValue(0)
            const opacity = motionValue(0)

            const Component = () => (
                <motion.div
                    animate={{ opacity: 1, x: 20 }}
                    transition={{
                        default: { type: false },
                        x: { type: "tween", from: 10, ease: () => 0.5 },
                    }}
                    onUpdate={() => {
                        frame.read(() => {
                            resolve([x.get(), opacity.get()])
                        })
                    }}
                    style={{ x, opacity }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toEqual([15, 1])
    })

    test("accepts base transition settings", async () => {
        const promise = new Promise((resolve) => {
            const x = motionValue(0)
            const opacity = motionValue(0)

            const Component = () => (
                <motion.div
                    animate={{ opacity: 1, x: 20 }}
                    transition={{
                        type: false,
                        duration: 1,
                        x: { type: "tween", from: 10, ease: () => 0.5 },
                    }}
                    onUpdate={() => {
                        frame.read(() => {
                            resolve([x.get(), opacity.get()])
                        })
                    }}
                    style={{ x, opacity }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toEqual([15, 1])
    })

    test("when value is removed from animate, animate back to value read from DOM", async () => {
        return new Promise<void>(async (resolve) => {
            const ref = createRef()

            const props: any = {
                ref,
                style: { opacity: 0.5 },
                animate: { opacity: 1 },
                transition: { type: false },
            }

            const { rerender } = render(<motion.div {...props} />)

            rerender(<motion.div {...props} />)

            await nextFrame()

            expect(ref.current).toHaveStyle("opacity: 1")

            rerender(<motion.div {...props} animate={{}} />)
            rerender(<motion.div {...props} animate={{}} />)

            await nextFrame()

            expect(ref.current).toHaveStyle("opacity: 0.5")

            resolve()
        })
    })

    test("respects repeatDelay prop", async () => {
        MotionGlobalConfig.useManualTiming = true
        const x = motionValue(0)
        const Component = () => (
            <motion.div
                animate={{ x: [0, 20] }}
                transition={{
                    x: {
                        type: "tween",
                        duration: 0,
                        repeatDelay: 0.1,
                        repeat: 1,
                        repeatType: "reverse",
                    },
                }}
                style={{ x }}
            />
        )
        const { rerender } = render(<Component />)
        rerender(<Component />)

        // 50ms in, x has jumped to 20 and is inside the 100ms repeat delay
        await stepFrames(50)
        expect(x.get()).toBe(20)
    })

    test("Correctly applies final keyframe with repeatType reverse and odd numbered repeat", async () => {
        const promise = new Promise<number>((resolve) => {
            const x = motionValue(0)
            const Component = () => (
                <motion.div
                    animate={{ x: [0, 20] }}
                    transition={{
                        x: {
                            type: "tween",
                            duration: 0.1,
                            repeatDelay: 0.1,
                            repeat: 1,
                            repeatType: "reverse",
                        },
                    }}
                    onAnimationComplete={() => {
                        frame.postRender(() => resolve(x.get()))
                    }}
                    style={{ x }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toBe(0)
    })

    test("Correctly applies final keyframe with repeatType mirror and odd numbered repeat", async () => {
        const promise = new Promise<number>((resolve) => {
            const x = motionValue(0)
            const Component = () => (
                <motion.div
                    animate={{ x: [0, 20] }}
                    transition={{
                        x: {
                            type: "tween",
                            duration: 0.1,
                            repeatDelay: 0.1,
                            repeat: 1,
                            repeatType: "mirror",
                        },
                    }}
                    onAnimationComplete={() => {
                        frame.postRender(() => resolve(x.get()))
                    }}
                    style={{ x }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toBe(0)
    })

    test("Correctly applies final keyframe with repeatType loop and odd numbered repeat", async () => {
        const promise = new Promise<number>((resolve) => {
            const x = motionValue(0)
            const Component = () => (
                <motion.div
                    animate={{ x: [0, 20] }}
                    transition={{
                        x: {
                            type: "tween",
                            duration: 0.1,
                            repeatDelay: 0.1,
                            repeat: 1,
                            repeatType: "loop",
                        },
                    }}
                    onAnimationComplete={() => {
                        frame.postRender(() => resolve(x.get()))
                    }}
                    style={{ x }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toBe(20)
    })

    test("Correctly applies final keyframe with repeatType reverse and even numbered repeat", async () => {
        const promise = new Promise<number>((resolve) => {
            const x = motionValue(0)
            const Component = () => (
                <motion.div
                    animate={{ x: [0, 20] }}
                    transition={{
                        x: {
                            type: "tween",
                            duration: 0.1,
                            repeatDelay: 0.1,
                            repeat: 2,
                            repeatType: "reverse",
                        },
                    }}
                    onAnimationComplete={() => {
                        frame.postRender(() => resolve(x.get()))
                    }}
                    style={{ x }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toBe(20)
    })

    test("Correctly applies final keyframe with repeatType mirror and even numbered repeat", async () => {
        const promise = new Promise<number>((resolve) => {
            const x = motionValue(0)
            const Component = () => (
                <motion.div
                    animate={{ x: [0, 20] }}
                    transition={{
                        x: {
                            type: "tween",
                            duration: 0.1,
                            repeatDelay: 0.1,
                            repeat: 2,
                            repeatType: "mirror",
                        },
                    }}
                    onAnimationComplete={() => {
                        frame.postRender(() => resolve(x.get()))
                    }}
                    style={{ x }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toBe(20)
    })

    test("Correctly applies final keyframe with repeatType loop and even numbered repeat", async () => {
        const promise = new Promise<number>((resolve) => {
            const x = motionValue(0)
            const Component = () => (
                <motion.div
                    animate={{ x: [0, 20] }}
                    transition={{
                        x: {
                            type: "tween",
                            duration: 0.1,
                            repeatDelay: 0.1,
                            repeat: 2,
                            repeatType: "loop",
                        },
                    }}
                    onAnimationComplete={() => {
                        frame.postRender(() => resolve(x.get()))
                    }}
                    style={{ x }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
        return expect(promise).resolves.toBe(20)
    })

    test("animates previously unseen properties, instant animation", async () => {
        const Component = ({ animate }: any) => (
            <motion.div animate={animate} transition={{ type: false }} />
        )
        const { container, rerender } = render(
            <Component animate={{ x: 100 }} />
        )
        rerender(<Component animate={{ x: 100 }} />)

        rerender(<Component animate={{ y: 100 }} />)
        rerender(<Component animate={{ y: 100 }} />)

        await nextFrame()

        return expect(container.firstChild as Element).toHaveStyle(
            "transform: translateY(100px)"
        )
    })

    test("animates previously unseen properties", async () => {
        const Component = ({ animate }: any) => (
            <motion.div animate={animate} transition={{ duration: 0 }} />
        )
        const { container, rerender } = render(
            <Component animate={{ x: 100 }} />
        )
        rerender(<Component animate={{ x: 100 }} />)

        rerender(<Component animate={{ y: 100 }} />)
        rerender(<Component animate={{ y: 100 }} />)

        await nextFrame()
        await nextFrame()

        return expect(container.firstChild as Element).toHaveStyle(
            "transform: translateY(100px)"
        )
    })

    test("converts unseen zero unit types to number", async () => {
        const promise = new Promise<ChildNode>((resolve) => {
            const Component = () => (
                <motion.div
                    animate={{ borderRadius: 20 }}
                    transition={{ duration: 0.01 }}
                    onAnimationComplete={() => {
                        resolve(container.firstChild as ChildNode)
                    }}
                    style={{ borderRadius: "0px" }}
                />
            )
            const { container, rerender } = render(<Component />)
            rerender(<Component />)
        })

        return expect(promise).resolves.toHaveStyle("border-radius: 20px")
    })

    test("animates previously unseen CSS variables", async () => {
        const promise = new Promise<string>((resolve) => {
            let latestColor = ""
            const Component = () => (
                <motion.div
                    style={{ "--foo": "#fff" } as any}
                    animate={{ "--foo": "#000" } as any}
                    onUpdate={(latest) => {
                        latestColor = latest["--foo"] as string
                    }}
                    onAnimationComplete={() => {
                        resolve(latestColor)
                    }}
                    transition={{ type: false }}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })

        return expect(promise).resolves.toBe("#000")
    })

    test("doesn't render unseen values before their origin is read", async () => {
        const setProperty = vi.spyOn(
            CSSStyleDeclaration.prototype,
            "setProperty"
        )
        const { container } = render(
            <motion.div
                initial={{ opacity: 0.5 }}
                animate={{ "--foo": 100 } as any}
                transition={{ delay: 1 }}
            />
        )
        const element = container.firstChild as HTMLElement
        element.style.opacity = ""

        // Flush the mount render, which runs before the origin is read
        await Promise.resolve()
        const { opacity } = element.style

        await nextFrame()
        const written = setProperty.mock.calls
            .filter(([name]) => name === "--foo")
            .map(([, value]) => value)
        setProperty.mockRestore()

        expect(opacity).toBe("0.5")
        expect(written).not.toContain(undefined)
    })

    test("animates a removed transform back to its default when initial is set", async () => {
        const check = async (initial: any) => {
            const Component = ({ animate }: any) => (
                <motion.div
                    initial={initial}
                    animate={animate}
                    variants={{ hidden: { opacity: 0 } }}
                    transition={{ duration: 0 }}
                />
            )
            const { container, rerender } = render(
                <Component animate={{ opacity: 1, x: 100 }} />
            )
            await new Promise((resolve) => setTimeout(resolve, 50))
            rerender(<Component animate={{ opacity: 1 }} />)
            await new Promise((resolve) => setTimeout(resolve, 50))
            await nextFrame()
            return (container.firstChild as HTMLElement).style.transform
        }

        expect(await check({ opacity: 0 })).toBe("none")
        expect(await check("hidden")).toBe("none")
    })

    test("renders an independent transform's base, and nothing before its origin is read", async () => {
        const transformOnMount = async (props: any) => {
            const { container } = render(
                <motion.div transition={{ delay: 1 }} {...props} />
            )
            const element = container.firstChild as HTMLElement
            const beforeMount = element.style.transform

            // Flush the mount render
            await Promise.resolve()
            return [beforeMount, element.style.transform]
        }

        // The origin can be read from the computed transform, so don't
        // overwrite it first
        expect(await transformOnMount({ animate: { x: 100 } })).toEqual([
            "",
            "",
        ])
        expect(
            await transformOnMount({ animate: { x: 100 }, style: { x: 20 } })
        ).toEqual(["translateX(20px)", "translateX(20px)"])
        expect(
            await transformOnMount({ animate: { x: 100 }, initial: { x: 10 } })
        ).toEqual(["translateX(10px)", "translateX(10px)"])
    })

    test("forces an animation to fallback if has been set to `null`", async () => {
        const promise = new Promise(async (resolve) => {
            const complete = () => resolve(true)
            const Component = ({ animate, onAnimationComplete }: any) => (
                <motion.div
                    animate={animate}
                    onAnimationComplete={onAnimationComplete}
                    transition={{ type: false }}
                />
            )
            const { container, rerender } = render(
                <Component animate={{ x: 100 }} />
            )
            await nextFrame()
            rerender(<Component animate={{ x: null }} />)
            rerender(<Component animate={{ x: null }} />)
            await nextFrame()
            expect(container.firstChild as Element).toHaveStyle(
                "transform: none"
            )
            rerender(
                <Component
                    animate={{ x: 100 }}
                    onAnimationComplete={complete}
                />
            )
            rerender(
                <Component
                    animate={{ x: 100 }}
                    onAnimationComplete={complete}
                />
            )
        })
        return expect(promise).resolves.toBe(true)
    })
    test("mount animation doesn't run if `initial={false}`", async () => {
        const onComplete = vi.fn()
        const x = motionValue(0)
        const y = motionValue(0)
        const z = motionValue(0)
        const promise = new Promise<void>((resolve) => {
            const Component = () => (
                <motion.div
                    initial={false}
                    animate={{
                        x: 20,
                        y: 20,
                        transitionEnd: { x: 10, z: 20 },
                    }}
                    transition={{ type: false }}
                    style={{ x, y, z }}
                    onAnimationComplete={onComplete}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
            setTimeout(() => resolve(), 10)
        })
        await promise
        expect(onComplete).not.toBeCalled()
        expect([x.get(), y.get(), z.get()]).toEqual([10, 20, 20])
    })
    test("unmount cancels active animations", async () => {
        MotionGlobalConfig.useManualTiming = true
        const onComplete = vi.fn()
        const Component = ({ isVisible }: any) =>
            isVisible && (
                <motion.div
                    animate={{ x: 20 }}
                    transition={{ duration: 0.2 }}
                    onAnimationComplete={() => onComplete()}
                />
            )
        const { rerender } = render(<Component isVisible />)
        rerender(<Component isVisible />)

        await stepFrames(100)
        rerender(<Component isVisible={false} />)
        rerender(<Component isVisible={false} />)

        await stepFrames(200)
        expect(onComplete).not.toBeCalled()
    })

    test("animate prop accepts pathOffset", () => {
        const Component = () => (
            <motion.div animate={{ pathOffset: 1, pathSpacing: 1 }} />
        )
        render(<Component />)
    })

    test("Correctly animates from RGB to HSLA", async () => {
        const element = await new Promise<HTMLDivElement>((resolve) => {
            const Component = () => {
                const ref = useRef<HTMLDivElement>(null)
                return (
                    <motion.div
                        ref={ref}
                        initial={{ backgroundColor: "rgb(0, 153, 255)" }}
                        animate={{ backgroundColor: "hsl(345, 100%, 60%)" }}
                        onAnimationComplete={() =>
                            ref.current && resolve(ref.current)
                        }
                        transition={{ duration: 0.01 }}
                    />
                )
            }
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })

        return expect(element).toHaveStyle(
            "background-color: hsl(345, 100%, 60%)"
        )
    })

    test("Correctly animates from HEX to HSLA", async () => {
        const element = await new Promise<HTMLDivElement>((resolve) => {
            const Component = () => {
                const ref = useRef<HTMLDivElement>(null)
                return (
                    <motion.div
                        ref={ref}
                        initial={{ backgroundColor: "#0088ff" }}
                        animate={{ backgroundColor: "hsl(345, 100%, 60%)" }}
                        onAnimationComplete={() => {
                            ref.current && resolve(ref.current)
                        }}
                        transition={{ duration: 0.01 }}
                    />
                )
            }
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })

        return expect(element).toHaveStyle(
            "background-color: hsl(345, 100%, 60%)"
        )
    })

    test("Correctly animates from HSLA to Hex", async () => {
        const element = await new Promise<HTMLDivElement>((resolve) => {
            const Component = () => {
                const ref = useRef<HTMLDivElement>(null)
                return (
                    <motion.div
                        ref={ref}
                        initial={{ backgroundColor: "hsla(345, 100%, 60%, 1)" }}
                        animate={{ backgroundColor: "#0088ff" }}
                        onAnimationComplete={() =>
                            ref.current && resolve(ref.current)
                        }
                        transition={{ duration: 0.01 }}
                    />
                )
            }
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })

        return expect(element).toHaveStyle(
            "background-color: rgba(0, 136, 255, 1)"
        )
    })

    test("Correctly animates from HSLA to RGB", async () => {
        const element = await new Promise<HTMLDivElement>((resolve) => {
            const Component = () => {
                const ref = useRef<HTMLDivElement>(null)
                return (
                    <motion.div
                        ref={ref}
                        initial={{ backgroundColor: "hsla(345, 100%, 60%, 1)" }}
                        animate={{ backgroundColor: "rgba(0, 136, 255, 1)" }}
                        onAnimationComplete={() =>
                            ref.current && resolve(ref.current)
                        }
                        transition={{ duration: 0.01 }}
                    />
                )
            }
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })

        return expect(element).toHaveStyle(
            "background-color: rgba(0, 136, 255, 1)"
        )
    })

    test("animationStart event fires as expected", async () => {
        const testFn = await new Promise<Function>((resolve) => {
            const fn = vi.fn()
            const Component = () => {
                const x = useMotionValue(0)
                useMotionValueEvent(x, "animationStart", fn)

                return (
                    <motion.div
                        animate={{ x: 100 }}
                        transition={{ duration: 0.01 }}
                        style={{ x }}
                        onUpdate={() => resolve(fn)}
                    />
                )
            }
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })

        return expect(testFn).toHaveBeenCalled()
    })

    test("doesn't error when provided unknown animation type", async () => {
        const Component = () => {
            return (
                <motion.div
                    animate={{ x: 100 }}
                    transition={{ type: "test" } as any}
                />
            )
        }
        const { rerender } = render(<Component />)
        rerender(<Component />)
    })

    test("correctly implements custom mix function", async () => {
        MotionGlobalConfig.mix = (() => () => "black") as any
        return new Promise<boolean>((resolve) => {
            const Component = () => {
                return (
                    <motion.div
                        initial={{ backgroundColor: "rgba(255, 255, 0, 1)" }}
                        animate={{
                            backgroundColor: "color(display-p3 0 1 0 / 0.5)",
                        }}
                        transition={{ duration: 0.1 } as any}
                        onUpdate={({ backgroundColor }) => {
                            expect(backgroundColor).toBe("black")
                            delete MotionGlobalConfig.mix
                            resolve(true)
                        }}
                    />
                )
            }
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })
    })

    test("Correctly animates complex value types on first rerender", async () => {
        const result = await new Promise<string[]>((resolve) => {
            const output: string[] = []
            const Component = () => {
                return (
                    <motion.div
                        animate={{
                            background:
                                "linear-gradient(0deg, hsl(216, 100%, 50%) 0%, hsl(301, 100%, 50%) 100%)",
                        }}
                        onUpdate={({ background }) =>
                            output.push(background as string)
                        }
                        onAnimationComplete={() => resolve(output)}
                        style={{
                            background:
                                "linear-gradient(180deg, hsl(216, 100%, 50%) 0%, hsl(301, 100%, 50%) 100%)",
                        }}
                    />
                )
            }
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })

        return expect(result.length).not.toBe(1)
    })

    test("Doesn't double-add listeners to externally-provided motion values", async () => {
        const result = await new Promise<number>((resolve) => {
            const Component = () => {
                const x = useMotionValue(0)
                return (
                    <motion.div
                        animate={{ x: 100 }}
                        transition={{ duration: 0.01 }}
                        onAnimationStart={() =>
                            resolve(countChangeSubscribers(x))
                        }
                        style={{ x }}
                    />
                )
            }
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })

        return expect(result).toBe(1)
    })

    test("Positional values without specific handlers are not measured", async () => {
        const result = await new Promise<boolean>((resolve) => {
            const Component = () => {
                return (
                    <motion.div
                        initial={{ rotate: "10deg", x: 100 }}
                        animate={{ rotate: "2turn", x: 200 }}
                        transition={{ duration: 0.01 }}
                        onAnimationComplete={() => resolve(true)}
                    />
                )
            }
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })

        return expect(result).toBe(true)
    })

    test("Resets motion values to initial after Suspense remount", async () => {
        const opacity = motionValue(1)
        const scale = motionValue(1)

        let triggerSuspense: () => void
        let resolveSuspense: () => void

        // A component that suspends when triggered
        const SuspendingChild = () => {
            const [suspended, setSuspended] = useState(false)
            triggerSuspense = () => setSuspended(true)

            if (suspended) {
                throw new Promise<void>((resolve) => {
                    resolveSuspense = () => {
                        setSuspended(false)
                        resolve()
                    }
                })
            }

            return (
                <motion.div
                    initial={{ opacity: 0, scale: 0 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.05 }}
                    style={{ opacity, scale }}
                />
            )
        }

        const Component = () => (
            <Suspense fallback={<div>Loading...</div>}>
                <SuspendingChild />
            </Suspense>
        )

        const { rerender } = render(<Component />)
        rerender(<Component />)

        // Wait for initial animation to progress
        await act(async () => {
            await nextFrame()
            await nextFrame()
        })

        // Trigger suspension mid-animation
        await act(async () => {
            triggerSuspense!()
        })

        /**
         * Record what the values are set to from the remount on. The replayed
         * animation can tick before act() returns on a loaded machine, so
         * reading the values afterwards isn't reliable.
         */
        const opacityChanges: number[] = []
        const scaleChanges: number[] = []

        // Resolve suspension to remount
        await act(async () => {
            opacity.on("change", (v) => opacityChanges.push(v))
            scale.on("change", (v) => scaleChanges.push(v))
            resolveSuspense!()
        })

        // After remount, values should be reset to initial (not stuck at
        // intermediate animation values)
        expect(opacityChanges[0]).toBe(0)
        expect(scaleChanges[0]).toBe(0)
    })

    test("Keeps motion values after Suspense remount with keepValuesOnRemount", async () => {
        const opacity = motionValue(1)

        let triggerSuspense: () => void
        let resolveSuspense: () => void

        const SuspendingChild = () => {
            const [suspended, setSuspended] = useState(false)
            triggerSuspense = () => setSuspended(true)

            if (suspended) {
                throw new Promise<void>((resolve) => {
                    resolveSuspense = () => {
                        setSuspended(false)
                        resolve()
                    }
                })
            }

            return (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.05 }}
                    style={{ opacity }}
                />
            )
        }

        const presence = {
            id: "keep",
            isPresent: true,
            register: () => () => {},
            keepValuesOnRemount: true,
        }

        const Component = () => (
            <PresenceContext.Provider value={presence}>
                <Suspense fallback={<div>Loading...</div>}>
                    <SuspendingChild />
                </Suspense>
            </PresenceContext.Provider>
        )

        const { rerender } = render(<Component />)
        rerender(<Component />)

        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 150))
        })
        expect(opacity.get()).toBe(1)

        await act(async () => {
            triggerSuspense!()
        })

        const opacityChanges: number[] = []
        await act(async () => {
            opacity.on("change", (v) => opacityChanges.push(v))
            resolveSuspense!()
        })

        expect(opacityChanges).not.toContain(0)
        expect(opacity.get()).toBe(1)
    })
})

/**
 * When an already-revealed Suspense boundary re-suspends and then resolves,
 * React re-attaches refs and re-runs layout effects, but content that bails
 * out of rendering (e.g. memoized by the React Compiler) doesn't re-run
 * passive effects.
 */
describe("Suspense boundary re-suspends and reveals memoized content", () => {
    const wait = (ms: number) =>
        act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))

    function renderInSuspense(content: React.ReactNode) {
        let resolveSuspense!: () => void
        const promise = new Promise<void>((resolve) => {
            resolveSuspense = resolve
        })
        let isResolved = false
        let suspend!: () => void

        const Suspender = () => {
            const [isSuspended, setSuspended] = useState(false)
            suspend = () => setSuspended(true)
            if (isSuspended && !isResolved) throw promise
            return null
        }

        const { container } = render(
            <Suspense fallback={<div data-testid="fallback" />}>
                <Suspender />
                {content}
            </Suspense>,
            false
        )

        const get = (testId: string) =>
            container.querySelector<HTMLElement>(`[data-testid="${testId}"]`)

        const reSuspend = async (whileSuspended?: VoidFunction) => {
            await act(async () => suspend())
            expect(get("fallback")).not.toBeNull()
            whileSuspended?.()

            await act(async () => {
                isResolved = true
                resolveSuspense()
            })
            await wait(200)
            expect(get("fallback")).toBeNull()
        }

        return { get, reSuspend }
    }

    test("enter animation replays to completion", async () => {
        const { get, reSuspend } = renderInSuspense(
            <motion.div
                data-testid="box"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.05 }}
            />
        )

        await wait(200)
        expect(get("box")!.style.opacity).toBe("1")

        await reSuspend()
        expect(get("box")!.style.opacity).toBe("1")
    })

    test("an overdue animation stopped by the remount doesn't complete", async () => {
        const onAnimationComplete = vi.fn()
        const { get, reSuspend } = renderInSuspense(
            <motion.div
                data-testid="box"
                initial={{ opacity: 1 }}
                animate={{ opacity: 0, transitionEnd: { display: "none" } }}
                transition={{ duration: 0.3 }}
                onAnimationComplete={onAnimationComplete}
            />
        )

        await act(async () => {
            await nextFrame()
            await nextFrame()
        })

        // Hold up the main thread past the animation's end, then remount
        await reSuspend(() => {
            const start = performance.now()
            while (performance.now() - start < 400) {}
        })

        // The replayed animation is still running, so its end isn't applied
        expect(get("box")!.style.display).toBe("")
        expect(onAnimationComplete).not.toHaveBeenCalled()
    })

    test("accelerated enter animation still running at the remount replays to its target", async () => {
        /**
         * WAAPI animations that only finish when told to, like a finish
         * event held up by a busy main thread.
         */
        const animations: any[] = []
        Element.prototype.animate = vi.fn().mockImplementation(() => {
            const animation = {
                cancel: () => (animation.playState = "idle"),
                onfinish: null as null | VoidFunction,
                playbackRate: 1,
                currentTime: 0,
                startTime: performance.now(),
                playState: "running",
                effect: { getComputedTiming: () => ({ duration: 50 }) },
            }
            animations.push(animation)
            return animation
        })
        const finishAll = () =>
            act(() => {
                for (const animation of animations) {
                    if (animation.playState === "running") {
                        animation.playState = "finished"
                        animation.onfinish?.()
                    }
                }
            })

        try {
            const { get, reSuspend } = renderInSuspense(
                <motion.div
                    data-testid="box"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.05 }}
                />
            )

            // Past the animation's duration, but it hasn't finished yet
            await wait(100)
            expect(animations.length).toBe(1)

            await reSuspend()
            await finishAll()
            await wait(50)

            expect(get("box")!.style.opacity).toBe("1")
        } finally {
            delete (Element.prototype as any).animate
        }
    })

    test("children added after the reveal aren't staggered", async () => {
        let addItem!: () => void

        const List = () => {
            const [count, setCount] = useState(3)
            addItem = () => setCount((c) => c + 1)

            return (
                <motion.ul
                    initial="hidden"
                    animate="visible"
                    variants={{
                        hidden: {},
                        visible: {
                            transition: { delayChildren: stagger(0.2) },
                        },
                    }}
                >
                    {Array.from({ length: count }, (_, i) => (
                        <motion.li
                            key={i}
                            data-testid={`item-${i}`}
                            variants={{
                                hidden: { opacity: 0 },
                                visible: {
                                    opacity: 1,
                                    transition: { duration: 0.05 },
                                },
                            }}
                        />
                    ))}
                </motion.ul>
            )
        }

        const { get, reSuspend } = renderInSuspense(<List />)

        await wait(600)
        await reSuspend()
        await wait(600)

        await act(async () => addItem())
        await wait(200)

        // Only item-3 is entering, so it shouldn't be delayed by 3 * 0.2s
        expect(get("item-3")!.style.opacity).toBe("1")
    })
})
