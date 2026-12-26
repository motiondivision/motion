/**
 * Animations get their playback controls from supportPlayback(), which
 * the code that hands an animation to its caller calls first. Each of
 * those is checked here from a fresh copy of the library, where nothing
 * has called it yet.
 */
type Library = typeof import("../../index")

const fresh = (
    callback: (library: Library, hasControls: () => boolean) => void
) => {
    jest.isolateModules(() => {
        const library: Library = require("../../index")
        const { ValueTrack } = require("../MultiValueAnimation")
        callback(library, () => "pause" in ValueTrack.prototype)
    })
}

const createVisualElement = ({ HTMLVisualElement }: Library) => {
    const visualElement = new HTMLVisualElement({
        props: {},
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
    visualElement.mount(document.createElement("div"))
    return visualElement
}

const expectControls = (animation: any) => {
    animation.pause()
    expect(animation.state).toBe("paused")

    animation.time = 0.5
    expect(animation.time).toBe(0.5)

    animation.speed = 2
    expect(animation.speed).toBe(2)

    expect(animation.duration).toBe(1)
    expect(animation.iterationDuration).toBe(1)

    animation.play()
    expect(animation.state).toBe("running")

    animation.cancel()
    expect(animation.state).toBe("idle")

    animation.play()
    animation.complete()
    expect(animation.state).toBe("finished")
}

const transition = { duration: 1, ease: "linear" as const }

describe("playback controls", () => {
    test("an animation a component starts has none", () => {
        fresh((library, hasControls) => {
            const visualElement = createVisualElement(library)
            library.animateVisualElement(visualElement, {
                opacity: 0.5,
                transition,
            })

            const animation = visualElement.getValue("opacity")!.animation!
            expect(hasControls()).toBe(false)

            /**
             * What a motion value's animation is typed as having.
             */
            expect(animation.state).toBe("running")
            expect(typeof animation.then).toBe("function")
            animation.stop()
            expect(animation.state).toBe("idle")
        })
    })

    test("animateMotionValue() gives them to callers outside the library", () => {
        fresh((library, hasControls) => {
            const value = library.motionValue(0)
            expect(hasControls()).toBe(false)
            value.start(library.animateMotionValue("", value, 100, transition))

            expect(value.isAnimating()).toBe(true)
            expectControls(value.animation)
            value.stop()
            expect(value.isAnimating()).toBe(false)
        })
    })

    /**
     * An inspector behind __MOTION_INSPECT__ is handed each animation as
     * it starts, and controls it.
     */
    test("an inspector gets them with the animation a component starts", async () => {
        const inspected: any[] = []
        ;(globalThis as any).__MOTION_INSPECT__ = (record: any) => {
            /**
             * There when the inspector is told, not after.
             */
            expect(typeof record.animation.pause).toBe("function")
            inspected.push(record)
        }

        let nextFrame!: () => Promise<void>
        try {
            fresh((library) => {
                nextFrame = () =>
                    new Promise<void>((resolve) =>
                        library.frame.postRender(() => resolve())
                    )
                library.animateVisualElement(createVisualElement(library), {
                    opacity: 0.5,
                    transition,
                })
            })
            await nextFrame()

            expect(inspected).toHaveLength(1)
            expectControls(inspected[0].animation)
        } finally {
            delete (globalThis as any).__MOTION_INSPECT__
        }
    })

    test("animateSingleValue() gives them", () => {
        fresh((library, hasControls) => {
            expect(hasControls()).toBe(false)
            expectControls(library.animateSingleValue(0, 100, transition))
        })
    })

    test("animateValue() gives them", () => {
        fresh((library, hasControls) => {
            expect(hasControls()).toBe(false)
            expectControls(
                library.animateValue({
                    keyframes: [0, 100],
                    ease: "linear",
                    duration: 1000,
                })
            )
        })
    })

    test("animateElement() gives them", () => {
        fresh((library, hasControls) => {
            expect(hasControls()).toBe(false)
            const [animation] = library.animateElement(
                document.createElement("div"),
                { opacity: [0, 1] },
                transition
            )
            expectControls(animation)
        })
    })

    test("animateTarget() gives them to callers outside the library", () => {
        fresh((library, hasControls) => {
            const visualElement = createVisualElement(library)
            expect(hasControls()).toBe(false)
            const [animation] = library.animateTarget(visualElement, {
                opacity: 0.5,
                transition,
            })
            expectControls(animation)
        })
    })

    test("an animation started before they were given has them after", () => {
        fresh((library, hasControls) => {
            const visualElement = createVisualElement(library)
            library.animateVisualElement(visualElement, {
                opacity: 0.5,
                transition,
            })
            const animation = visualElement.getValue("opacity")!.animation!
            expect(hasControls()).toBe(false)

            library.supportPlayback()

            expectControls(animation)
        })
    })

    test("controls are not listed among an animation's own keys", () => {
        fresh((library) => {
            const animation = library.animateSingleValue(0, 100, transition)
            const keys: string[] = []
            for (const key in animation) keys.push(key)
            expect(keys).not.toContain("pause")
            expect(keys).not.toContain("time")
            animation.stop()
        })
    })
})
