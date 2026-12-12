// Ported from packages/framer-motion/src/animation/hooks/__tests__/use-animate.test.tsx
import "@testing-library/jest-dom"
import { render } from "@testing-library/react"
import { useEffect } from "react"
import { motionValue, scopeMotion, MotionConfig, useAnimate } from "motion/react"

describe("useAnimate", () => {
    test("Types work as expected", () => {
        const Component = () => {
            const [scope, animate] = useAnimate()

            useEffect(() => {
                expect(() => {
                    animate("div", { opacity: 1 })
                }).toThrow()

                animate(scope.current, { opacity: 1 })
            })

            return <div ref={scope} />
        }

        render(<Component />)
    })

    test("Animations removed from scope when finished", () => {
        return new Promise<void>((resolve) => {
            const Component = () => {
                const [scope, animate] = useAnimate()

                useEffect(() => {
                    const animation = animate(
                        scope.current,
                        { opacity: 1 },
                        { duration: 0.1 }
                    )

                    requestAnimationFrame(() => {
                        expect(scope.animations.length).toBe(1)
                    })

                    animation.finished.then(() => {
                        requestAnimationFrame(() => {
                            expect(scope.animations.length).toBe(0)
                            resolve()
                        })
                    })

                    return () => {
                        animation.stop()
                    }
                })

                return <div ref={scope} />
            }

            render(<Component />)
        })
    })

    test("Animates provided animation", async () => {
        return new Promise<void>((resolve) => {
            const Component = () => {
                const [scope, animate] = useAnimate()

                useEffect(() => {
                    animate(
                        scope.current,
                        { opacity: 0.5 },
                        { duration: 0.1 }
                    ).then(() => {
                        expect(scope.current).toHaveStyle("opacity: 0.5;")
                        resolve()
                    })
                })

                return <div ref={scope} />
            }

            render(<Component />)
        })
    })

    test("Stops animations when unmounted", async () => {
        let frameCount = 0
        let unmount = () => {}

        await new Promise<void>((resolve) => {
            const Component = () => {
                const [scope, animate] = useAnimate()

                useEffect(() => {
                    animate(
                        scope.current,
                        { opacity: 0.5 },
                        {
                            duration: 20,
                            onUpdate: () => {
                                frameCount++
                                if (frameCount === 3) {
                                    unmount()
                                    setTimeout(() => {
                                        resolve()
                                    }, 50)
                                }
                            },
                        }
                    )
                })

                return <div ref={scope} />
            }

            unmount = render(<Component />).unmount
        })

        expect(frameCount).toEqual(3)
    })

    test("Stops an animation played again after finishing on unmount", async () => {
        const x = motionValue(0)
        let animation: any

        const Component = () => {
            const [scope, animate] = useAnimate()

            useEffect(() => {
                animation = animate(x, 100, { duration: 0.1 })
            }, [])

            return <div ref={scope} />
        }

        const { unmount } = render(<Component />)
        await animation
        animation.time = 0
        animation.play()
        await new Promise((resolve) => setTimeout(resolve, 20))

        unmount()
        const stopped = x.get()
        await new Promise((resolve) => setTimeout(resolve, 50))
        expect(x.get()).toBe(stopped)
        expect(stopped).toBeLessThan(100)
    })

    test("Sequences follow a scopeMotion() reduceMotion over useAnimate's, like single values", async () => {
        let single: HTMLDivElement | null = null
        let sequence: HTMLDivElement | null = null

        const Component = () => {
            const [scope, animate] = useAnimate()

            useEffect(() => {
                single = scope.current.children[0] as HTMLDivElement
                sequence = scope.current.children[1] as HTMLDivElement
                scopeMotion(
                    () => {
                        animate(single!, { x: 100 }, { duration: 10 })
                        animate([[sequence!, { x: 100 }, { duration: 10 }]])
                    },
                    { transition: { reduceMotion: true } }
                )
            }, [])

            return (
                <div ref={scope}>
                    <div />
                    <div />
                </div>
            )
        }

        render(<Component />)
        await new Promise((resolve) => setTimeout(resolve, 50))

        expect(single!.style.transform).toBe("translateX(100px)")
        expect(sequence!.style.transform).toBe("translateX(100px)")
    })

    test("Sequences follow MotionConfig reducedMotion", async () => {
        let element: HTMLDivElement | null = null

        const Component = () => {
            const [scope, animate] = useAnimate()

            useEffect(() => {
                element = scope.current
                animate([[scope.current, { x: 100 }, { duration: 10 }]])
            })

            return <div ref={scope} />
        }

        render(
            <MotionConfig reducedMotion="always">
                <Component />
            </MotionConfig>
        )
        await new Promise((resolve) => setTimeout(resolve, 50))

        expect(element!.style.transform).toBe("translateX(100px)")
    })

    test("Applies final value instantly when MotionConfig skipAnimations is true", () => {
        return new Promise<void>((resolve) => {
            const Component = () => {
                const [scope, animate] = useAnimate()

                useEffect(() => {
                    animate(scope.current, { opacity: 0.5 }, { duration: 10 })

                    setTimeout(() => {
                        expect(scope.current).toHaveStyle("opacity: 0.5;")
                        expect(scope.animations.length).toBe(0)
                        resolve()
                    }, 50)
                })

                return <div ref={scope} />
            }

            render(
                <MotionConfig skipAnimations>
                    <Component />
                </MotionConfig>
            )
        })
    })
})
