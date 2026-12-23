/**
 * Pages for tests/react/async-features.spec.ts. They have their own entry,
 * as the main one imports every test page, and any page that makes a
 * `motion` component loads the layout and drag features for all of them.
 */
import { AnimatePresence } from "framer-motion"
import { motion as asyncMotion } from "framer-motion/async"
import * as React from "react"
import { Profiler, StrictMode, useMemo, useRef, useState } from "react"
import ReactDOMClient from "react-dom/client"

const { Activity } = React as any

const params = new URLSearchParams(window.location.search)
const testCase = params.get("case")

const linear = (duration: number) =>
    ({ type: "tween", ease: "linear", duration } as const)

const box = { height: 100, background: "red" }

/**
 * A layout change, made before or after the layout feature arrives.
 */
function Layout({ motion = asyncMotion }) {
    const [isWide, setWide] = useState(false)

    return (
        <>
            <button id="toggle" onClick={() => setWide(!isWide)} />
            <motion.div
                id="box"
                layout
                transition={linear(10)}
                style={{ ...box, width: isWide ? 400 : 100 }}
            />
        </>
    )
}

/**
 * The layout feature arrives while the modal exits. The modal then enters
 * again before it's removed, and later exits with only its layout
 * animation to wait for.
 */
function Presence({ motion = asyncMotion }) {
    const [isOpen, setOpen] = useState(true)
    const [hasExit, setExit] = useState(true)

    return (
        <>
            <button id="toggle" onClick={() => setOpen(!isOpen)} />
            <button id="no-exit" onClick={() => setExit(false)} />
            <motion.div
                id="thumbnail"
                layoutId="shared"
                transition={linear(2)}
                style={{ ...box, width: 100 }}
            />
            <AnimatePresence>
                {isOpen && (
                    <motion.div
                        id="modal"
                        key="modal"
                        layoutId="shared"
                        exit={hasExit ? { opacity: 0.9 } : undefined}
                        transition={linear(2)}
                        style={{
                            ...box,
                            position: "absolute",
                            top: 300,
                            left: 300,
                            width: 300,
                        }}
                    />
                )}
            </AnimatePresence>
        </>
    )
}

/**
 * Two mounted elements share a layoutId when the layout feature arrives.
 */
function Shared({ motion = asyncMotion }) {
    return (
        <>
            <motion.div
                id="a"
                layoutId="shared"
                transition={linear(2)}
                style={{ ...box, width: 100 }}
            />
            <motion.div
                id="b"
                layoutId="shared"
                transition={linear(2)}
                style={{ ...box, width: 300, marginTop: 200, marginLeft: 200 }}
            />
        </>
    )
}

/**
 * The features arrive while the elements are hidden.
 */
function Hidden({ motion = asyncMotion }) {
    const [isHidden, setHidden] = useState(false)
    const [isWide, setWide] = useState(false)

    /**
     * With `memo`, the elements don't render again when they're shown.
     */
    const content = useMemo(
        () => (
            <motion.div id="parent" style={{ padding: 20 }}>
                <motion.div
                    id="box"
                    layout
                    transition={linear(10)}
                    style={{ ...box, width: isWide ? 400 : 100 }}
                />
                <motion.div
                    id="drag"
                    drag
                    dragMomentum={false}
                    style={{ ...box, width: 100, background: "blue" }}
                />
            </motion.div>
        ),
        [motion, isWide, params.has("memo") || isHidden]
    )

    return (
        <>
            <button id="hide" onClick={() => setHidden(!isHidden)} />
            <button id="toggle" onClick={() => setWide(!isWide)} />
            <Activity mode={isHidden ? "hidden" : "visible"}>
                {content}
            </Activity>
        </>
    )
}

/**
 * A page with only drag: its constraints are an element, which the drag
 * code measures. No component on it uses a layout prop until one is
 * added, which fetches the layout code after the drag code.
 */
function Constraints({ motion = asyncMotion }) {
    const area = useRef<HTMLDivElement>(null)
    const [hasLayout, setLayout] = useState(false)

    return (
        <div
            ref={area}
            id="area"
            style={{ width: 300, height: 300, background: "#ddd" }}
        >
            <button id="add-layout" onClick={() => setLayout(true)} />
            {hasLayout && <motion.div id="late" layout />}
            <motion.div
                id="drag"
                drag
                dragConstraints={area}
                dragElastic={0}
                dragMomentum={false}
                style={{ ...box, width: 100, background: "blue" }}
            />
        </div>
    )
}

/**
 * An element that's dragged while the layout code arrives, then moved by a
 * render before the pointer moves again.
 */
function Shift({ motion = asyncMotion }) {
    const [hasLayout, setLayout] = useState(false)
    const [height, setHeight] = useState(0)
    ;(window as any).addLayout = () => setLayout(true)
    ;(window as any).shift = () => setHeight(150)

    return (
        <div style={{ height: 600 }}>
            <div style={{ height }} />
            <motion.div
                id="drag"
                drag
                layout={hasLayout}
                dragMomentum={false}
                style={{ ...box, width: 100, background: "blue" }}
            />
        </div>
    )
}

/**
 * A rotated element that scales up while it's dragged.
 */
function Rotated({ motion = asyncMotion }) {
    return (
        <motion.div
            id="drag"
            drag
            dragMomentum={false}
            whileDrag={{ scale: 2 }}
            transition={linear(10)}
            style={{ ...box, width: 100, rotate: 90 }}
        />
    )
}

const cases: Record<string, typeof Layout> = {
    constraints: Constraints,
    layout: Layout,
    presence: Presence,
    rotated: Rotated,
    shared: Shared,
    shift: Shift,
    hidden: Hidden,
}

async function start() {
    /**
     * The components that bundle their features, to compare with.
     */
    const motion =
        params.get("impl") === "sync"
            ? (await import("framer-motion")).motion
            : undefined

    const Case = cases[testCase!]
    /**
     * Counts the commits React makes, so a test can tell if a feature
     * that arrives makes any component render.
     */
    ;(window as any).commits = 0
    const app = (
        <Profiler id="app" onRender={() => (window as any).commits++}>
            <Case motion={motion as typeof asyncMotion} />
        </Profiler>
    )

    ReactDOMClient.createRoot(document.getElementById("root")!).render(
        params.has("strict") ? <StrictMode>{app}</StrictMode> : app
    )
}

start()
