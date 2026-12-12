/**
 * Motion+ contract: React components and hooks (S50 A.1 to A.4, A.19,
 * B.15, B.16, C.19, C.20). Acceptance tests #31 to #38 and #43 to #46.
 */
import { act, render } from "@testing-library/react"
import {
    createRef,
    Fragment,
    StrictMode,
    useContext,
    useEffect,
    useState,
} from "react"
import {
    animate,
    AnimatePresence,
    motion,
    MotionConfig,
    MotionConfigContext,
    motionValue,
    MotionValue,
    PresenceChild,
    PresenceContext,
    resolveTransition,
    getValueTransition,
    useAnimationFrame,
    useComposedRefs,
    useIsomorphicLayoutEffect,
    useMotionValue,
    useMotionValueEvent,
    usePresence,
    useSpring,
    useTransform,
} from "motion/react"
import { manualTiming, stepAct } from "./step"

manualTiming()

const opacityOf = (el: Element | null) =>
    parseFloat((el as HTMLElement).style.opacity)

describe("motion component", () => {
    test("#44 §5 motion[tag] for any tag; unknown keys don't throw", () => {
        for (const tag of ["h1", "p", "li", "span", "svg", "circle"]) {
            expect([tag, !!(motion as any)[tag]]).toEqual([tag, true])
        }
        const tagFromProp = "not-a-real-tag"
        expect(() => (motion as any)[tagFromProp] || motion.span).not.toThrow()
        const Tag = (motion as any)["h1"] || motion.span
        const { container } = render(<Tag>Title</Tag>)
        expect(container.querySelector("h1")!.textContent).toBe("Title")
    })

    test("§6 motion.create(tag) inside useMemo", () => {
        const Section = motion.create("section")
        const { container } = render(<Section data-x="1" />)
        expect(container.querySelector("section")).not.toBeNull()
    })

    test("#45 motion.create(Fragment) renders no element and passes variants", async () => {
        const Frag = motion.create(Fragment)
        const { container } = render(
            <div data-testid="root">
                <Frag initial="hidden" animate="visible">
                    <motion.span
                        variants={{
                            hidden: { opacity: 0 },
                            visible: { opacity: 1 },
                        }}
                        transition={{ duration: 0.1 }}
                    />
                </Frag>
            </div>
        )
        const root = container.firstChild as HTMLElement
        expect(root.children).toHaveLength(1)
        expect(root.firstElementChild!.tagName).toBe("SPAN")
        await stepAct(300)
        expect(opacityOf(root.firstElementChild)).toBe(1)
    })

    test("#46 §7 a MotionValue child updates the text with no React render", async () => {
        const mv = motionValue("a")
        let renders = 0
        const Component = () => {
            renders++
            return <motion.span>{mv}</motion.span>
        }
        const { container } = render(<Component />)
        const span = container.querySelector("span")!
        expect(span.textContent).toBe("a")
        const before = renders
        act(() => mv.set("ab"))
        await stepAct(50)
        expect(span.textContent).toBe("ab")
        expect(renders).toBe(before)
    })

    test("§8 unknown props pass through to the DOM", () => {
        const { container } = render(
            <motion.li
                {...({ fx: "true" } as any)}
                data-index="2"
                aria-hidden="true"
                role="option"
                aria-roledescription="slide"
            />
        )
        const li = container.querySelector("li")!
        // `fx` renders as an empty attribute (ported fx-prop test)
        expect(li.hasAttribute("fx")).toBe(true)
        expect(li.getAttribute("data-index")).toBe("2")
        expect(li.getAttribute("aria-hidden")).toBe("true")
        expect(li.getAttribute("role")).toBe("option")
        expect(li.getAttribute("aria-roledescription")).toBe("slide")
    })

    test("§9 _dragX / _dragY are not forwarded to the DOM", () => {
        const x = motionValue(0)
        const { container } = render(
            <motion.div
                drag="x"
                {...({ _dragX: x, _dragY: false } as any)}
                dragMomentum={false}
            />
        )
        const div = container.firstChild as HTMLElement
        expect(div.getAttribute("_dragX")).toBeNull()
        expect(div.getAttribute("_dragx")).toBeNull()
    })

    test("§10 transformTemplate(latest, generated)", async () => {
        const template = vi.fn(
            (_latest: any, generated: string) =>
                `translate(-50%, -50%) ${generated}`
        )
        const { container } = render(
            <motion.div style={{ x: 10 }} transformTemplate={template} />
        )
        const div = container.firstChild as HTMLElement
        expect(div.style.transform).toBe(
            "translate(-50%, -50%) translateX(10px)"
        )
        // The values come formatted ("10px"), as the ported
        // transformTemplate tests require.
        const [latest, generated] = template.mock.calls[0]
        expect(parseFloat(latest.x)).toBe(10)
        expect(generated).toBe("translateX(10px)")
    })

    test("§11 variant arrays ignore empty and unknown labels; later wins", async () => {
        const { container } = render(
            <motion.div
                initial={false}
                animate={["default", "", "missing", "pressed", ""]}
                variants={{
                    default: { opacity: 1, scale: 1 },
                    pressed: { scale: 0.9 },
                }}
            />
        )
        await stepAct(50)
        const div = container.firstChild as HTMLElement
        expect(div.style.opacity).toBe("1")
        expect(div.style.transform).toBe("scale(0.9)")
    })
})

describe("animate() on an element (AnimateNumber)", () => {
    test("§17 y animated to the number 0 ends with transform none", async () => {
        const element = document.createElement("span")
        document.body.appendChild(element)
        animate(element, { y: [40, 0] }, { duration: 0.1 })
        await stepAct(50)
        expect(element.style.transform).toContain("translateY")
        await stepAct(200)
        expect(element.style.transform).toBe("none")
        element.remove()
    })

    test("A.6 per-value transitions from MotionConfigContext are used", async () => {
        const element = document.createElement("span")
        animate(element, { width: ["1em", "2em"], opacity: [0, 1] }, {
            opacity: { duration: 1, ease: "linear" },
            width: { type: "spring", duration: 0.1, bounce: 0 },
        } as any)
        await stepAct(500)
        expect(element.style.width).toBe("2em")
        const opacity = opacityOf(element)
        expect(opacity).toBeGreaterThan(0.3)
        expect(opacity).toBeLessThan(0.7)
    })
})

describe("transitions and MotionConfig", () => {
    test("C.20 §96 MotionConfigContext default object", () => {
        let value: any
        const Read = () => {
            value = useContext(MotionConfigContext)
            return null
        }
        render(<Read />)
        expect(value).toBeTruthy()
        expect(value.transition).toBeUndefined()
        expect(value.reducedMotion).toBe("never")
    })

    test("#31 a value animated with the MotionConfig transition", async () => {
        const progress = motionValue(0)
        const Gallery = () => {
            const { transition } = useContext(MotionConfigContext)
            useEffect(() => {
                animate(progress, 1, transition)
            }, [transition])
            return null
        }
        render(
            <MotionConfig transition={{ duration: 0.6, ease: "linear" }}>
                <Gallery />
            </MotionConfig>
        )
        await stepAct(300)
        expect(progress.get()).toBeGreaterThan(0.4)
        expect(progress.get()).toBeLessThan(0.6)
    })

    test("#31 a motion component uses the MotionConfig transition", async () => {
        const { container } = render(
            <MotionConfig transition={{ duration: 0.6, ease: "linear" }}>
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} />
            </MotionConfig>
        )
        await stepAct(300)
        const opacity = opacityOf(container.firstChild as Element)
        expect(opacity).toBeGreaterThan(0.35)
        expect(opacity).toBeLessThan(0.65)
    })

    test("#32 a component transition replaces the MotionConfig transition", async () => {
        const { container } = render(
            <MotionConfig transition={{ duration: 20, ease: "linear" }}>
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.2, ease: "linear" }}
                />
            </MotionConfig>
        )
        await stepAct(300)
        expect(opacityOf(container.firstChild as Element)).toBe(1)
    })

    test("#33 inherit: per-key transition resolved over the context", async () => {
        const progress = motionValue(0)
        let setOpen: (open: boolean) => void = () => {}
        const Gallery = ({ transition }: { transition: any }) => {
            const config = useContext(MotionConfigContext)
            const [open, set] = useState(false)
            setOpen = set
            useEffect(() => {
                const resolved =
                    resolveTransition(transition, config.transition) ??
                    config.transition
                if (open) {
                    animate(progress, 1, getValueTransition(resolved, "open"))
                } else if (progress.get() !== 0) {
                    animate(progress, 0, getValueTransition(resolved, "close"))
                }
            }, [open])
            return null
        }
        render(
            <MotionConfig transition={{ duration: 20, ease: "linear" }}>
                <Gallery
                    transition={{
                        inherit: true,
                        open: { inherit: true, duration: 0.2 },
                    }}
                />
            </MotionConfig>
        )
        act(() => setOpen(true))
        await stepAct(300)
        expect(progress.get()).toBe(1)
        act(() => setOpen(false))
        await stepAct(2000)
        expect(progress.get()).toBeGreaterThan(0.85)
        expect(progress.get()).toBeLessThan(0.95)
    })

    test("D50 inherit on a motion component merges over MotionConfig", async () => {
        const { container } = render(
            <MotionConfig transition={{ duration: 1, ease: "linear" }}>
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ inherit: true, delay: 0.5 } as any}
                />
            </MotionConfig>
        )
        await stepAct(400)
        // (an initial opacity of 0 renders as 0.001)
        expect(opacityOf(container.firstChild as Element)).toBeLessThan(0.01)
        await stepAct(600)
        const opacity = opacityOf(container.firstChild as Element)
        expect(opacity).toBeGreaterThan(0.3)
        expect(opacity).toBeLessThan(0.8)
    })
})

describe("PresenceChild and PresenceContext", () => {
    const Child = ({ exit = true }: { exit?: boolean }) => (
        <motion.div
            data-testid="child"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={exit ? { opacity: 0 } : undefined}
            transition={{ duration: 0.4, ease: "linear" }}
        />
    )

    const renderPresence = (exit = true) => {
        const onExitComplete = vi.fn()
        const ui = (isPresent: boolean) => (
            <PresenceChild
                isPresent={isPresent}
                onExitComplete={onExitComplete}
                presenceAffectsLayout={false}
                mode="sync"
            >
                <Child exit={exit} />
            </PresenceChild>
        )
        const result = render(ui(true))
        const child = () => result.getByTestId("child")
        return {
            onExitComplete,
            child,
            setPresent: (p: boolean) => result.rerender(ui(p)),
        }
    }

    test("#34 isPresent true fades in", async () => {
        const { child } = renderPresence()
        await stepAct(500)
        expect(opacityOf(child())).toBe(1)
    })

    test("#35 isPresent false runs the exit, then onExitComplete once", async () => {
        const { child, setPresent, onExitComplete } = renderPresence()
        await stepAct(500)
        setPresent(false)
        await stepAct(200)
        const mid = opacityOf(child())
        expect(mid).toBeGreaterThan(0)
        expect(mid).toBeLessThan(1)
        expect(onExitComplete).not.toHaveBeenCalled()
        await stepAct(400)
        expect(onExitComplete).toHaveBeenCalledTimes(1)
        expect(opacityOf(child())).toBe(0)
    })

    test("#36 back to present before the exit ends", async () => {
        const { child, setPresent, onExitComplete } = renderPresence()
        await stepAct(500)
        setPresent(false)
        await stepAct(150)
        setPresent(true)
        await stepAct(600)
        expect(onExitComplete).not.toHaveBeenCalled()
        expect(opacityOf(child())).toBe(1)
    })

    test("#37 a child with no exit completes at once", async () => {
        const { setPresent, onExitComplete } = renderPresence(false)
        await stepAct(500)
        setPresent(false)
        await stepAct(50)
        expect(onExitComplete).toHaveBeenCalledTimes(1)
    })

    test("#38 exit through variants reaches nested children", async () => {
        const onExitComplete = vi.fn()
        const ui = (isPresent: boolean) => (
            <PresenceChild
                isPresent={isPresent}
                onExitComplete={onExitComplete}
                presenceAffectsLayout={false}
                mode="sync"
            >
                <motion.div initial="hidden" animate="visible" exit="hidden">
                    <motion.div
                        data-testid="nested"
                        variants={{
                            hidden: { opacity: 0 },
                            visible: { opacity: 1 },
                        }}
                        transition={{ duration: 0.2 }}
                    />
                </motion.div>
            </PresenceChild>
        )
        const { rerender, getByTestId } = render(ui(true))
        await stepAct(400)
        expect(opacityOf(getByTestId("nested"))).toBe(1)
        rerender(ui(false))
        await stepAct(400)
        expect(opacityOf(getByTestId("nested"))).toBe(0)
        expect(onExitComplete).toHaveBeenCalledTimes(1)
    })

    test("§93 a standalone provider value; nearest provider wins", async () => {
        const outer = {
            id: "",
            initial: false as const,
            isPresent: true,
            register: () => () => {},
        }
        const { getByTestId } = render(
            <PresenceContext.Provider
                value={{ ...outer, initial: undefined as any }}
            >
                <PresenceContext.Provider value={outer}>
                    <motion.div
                        data-testid="box"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                    />
                </PresenceContext.Provider>
            </PresenceContext.Provider>
        )
        // initial: false from the nearest provider: starts at animate
        expect(getByTestId("box").style.opacity).toBe("1")
    })

    test("§42 usePresence outside AnimatePresence is [true, null]", () => {
        let result: any
        const Read = () => {
            result = usePresence()
            return null
        }
        render(<Read />)
        expect(result).toEqual([true, null])
    })

    test("A.1 AnimatePresence popLayout with anchorX renders and exits", async () => {
        const ui = (show: boolean) => (
            <AnimatePresence mode="popLayout" anchorX="right" initial={false}>
                {show && (
                    <motion.span
                        key="a"
                        data-testid="digit"
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.1 }}
                    />
                )}
            </AnimatePresence>
        )
        const { rerender, queryByTestId } = render(ui(true))
        rerender(ui(false))
        await stepAct(300)
        await act(async () => {})
        expect(queryByTestId("digit")).toBeNull()
    })
})

describe("hooks", () => {
    test("#43 §40 useTransform(fn) uses the latest closure on re-render", async () => {
        const offset = motionValue(10)
        let output: MotionValue<number> | undefined
        const Component = ({ n }: { n: number }) => {
            output = useTransform(() => offset.get() + n)
            return null
        }
        const { rerender } = render(<Component n={1} />)
        expect(output!.get()).toBe(11)
        rerender(<Component n={5} />)
        expect(output!.get()).toBe(15)
        act(() => offset.set(20))
        await stepAct(20)
        expect(output!.get()).toBe(25)
    })

    test("§39 useAnimationFrame calls the latest callback; delta in ms", async () => {
        const calls: string[] = []
        const deltas: number[] = []
        const Component = ({ label }: { label: string }) => {
            useAnimationFrame((_t, delta) => {
                calls.push(label)
                deltas.push(delta)
            })
            return null
        }
        const { rerender } = render(<Component label="a" />)
        await stepAct(50)
        rerender(<Component label="b" />)
        calls.length = 0
        await stepAct(50)
        expect(calls.length).toBeGreaterThan(0)
        expect(calls.every((c) => c === "b")).toBe(true)
        expect(deltas.some((d) => Math.abs(d - 1000 / 60) < 0.5)).toBe(true)
        expect(Math.max(...deltas)).toBeLessThanOrEqual(40)
    })

    test("§41 useMotionValueEvent calls the latest callback", () => {
        const v = motionValue(0)
        const seen: string[] = []
        const Component = ({ label }: { label: string }) => {
            useMotionValueEvent(v, "change", () => seen.push(label))
            return null
        }
        const { rerender } = render(<Component label="a" />)
        rerender(<Component label="b" />)
        act(() => v.set(1))
        expect(seen).toEqual(["b"])
    })

    test("§43 useSpring returns a value that supports jump()", async () => {
        let spring: MotionValue<number> | undefined
        let source: MotionValue<number> | undefined
        const Component = () => {
            source = useMotionValue(0)
            spring = useSpring(source, { stiffness: 1000, damping: 100 })
            return null
        }
        render(<Component />)
        act(() => source!.set(100))
        await stepAct(32)
        expect(spring!.get()).toBeGreaterThan(0)
        expect(spring!.get()).toBeLessThan(100)
        act(() => spring!.jump(100))
        expect(spring!.get()).toBe(100)
        expect(spring!.isAnimating()).toBe(false)
    })

    test("§57 useComposedRefs is stable and sets object and callback refs", () => {
        const objectRef = createRef<HTMLDivElement>()
        const callback = vi.fn()
        const composed: any[] = []
        const Component = () => {
            const ref = useComposedRefs<HTMLDivElement>(
                objectRef,
                callback,
                undefined
            )
            composed.push(ref)
            return <div ref={ref} />
        }
        const { rerender, unmount } = render(<Component />)
        rerender(<Component />)
        expect(composed[0]).toBe(composed[1])
        expect(objectRef.current).toBeInstanceOf(HTMLDivElement)
        expect(callback).toHaveBeenCalledWith(objectRef.current)
        unmount()
        expect(objectRef.current).toBeNull()
    })

    test("§58 useIsomorphicLayoutEffect runs before paint in the browser", () => {
        const order: string[] = []
        const Component = () => {
            useIsomorphicLayoutEffect(() => {
                order.push("layout")
            })
            useEffect(() => {
                order.push("effect")
            })
            return null
        }
        render(
            <StrictMode>
                <Component />
            </StrictMode>
        )
        expect(order[0]).toBe("layout")
    })
})
