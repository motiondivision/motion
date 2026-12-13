import {
    Children,
    isValidElement,
    Key,
    ReactElement,
    ReactNode,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react"
import { invariant } from "../../../utils/errors"
import { LayoutGroupContext } from "../../context/LayoutGroupContext"
import { usePresence } from "../../hooks/use-presence"
import type { AnimatePresenceProps, PresenceLayout } from "../../types"
import { useConstant } from "../../utils/use-constant"
import { useIsomorphicLayoutEffect } from "../../utils/use-isomorphic-effect"
import { PresenceChild } from "./PresenceChild"

const getKey = (child: ReactElement): Key => child.key ?? ""

const onlyElements = (children: ReactNode) =>
    Children.toArray(children).filter(isValidElement) as ReactElement[]

/**
 * Keeps removed children rendered until their exit animations finish.
 * Direct children are tracked by `key`.
 *
 * - `initial={false}`: children present on the first render skip their
 *   enter animation.
 * - `custom`: given to the exit variants of removed children.
 * - `mode`: `"sync"` (default) enters and exits at the same time, `"wait"`
 *   renders new children only once the exiting ones are gone,
 *   `"popLayout"` takes exiting children out of the layout.
 * - `propagate`: run exits when this is inside a child that an outer
 *   `AnimatePresence` removes.
 * - `onExitComplete`: once all exiting children are removed.
 */
export const AnimatePresence = ({
    children,
    custom,
    initial = true,
    onExitComplete,
    presenceAffectsLayout = true,
    mode = "sync",
    propagate = false,
    anchorX,
    anchorY,
    root,
    ...rest
}: AnimatePresenceProps & { exitBeforeEnter?: boolean }) => {
    process.env.NODE_ENV !== "production" &&
        invariant(
            !rest.exitBeforeEnter,
            'Replace exitBeforeEnter with mode="wait"'
        )

    const [parentPresent, safeToRemove] = usePresence(propagate)
    const isParentPresent = !propagate || parentPresent
    const { forceRender } = useContext(LayoutGroupContext)

    const present = useMemo(() => onlyElements(children), [children])
    const presentKeys = present.map(getKey)

    const isInitialRender = useRef(true)
    /**
     * Keys of exiting children -> whether their exit is complete.
     */
    const exiting = useConstant(() => new Map<Key, boolean>())
    const layout = useConstant<PresenceLayout>(() => ({ nodes_: new Set() }))
    const affectsLayout = presenceAffectsLayout && mode !== "popLayout"
    const latest = useRef({
        present,
        onExitComplete,
        exitDone_: false,
    }).current
    latest.onExitComplete = onExitComplete

    const [diffed, setDiffed] = useState(present)
    const [rendered, setRendered] = useState(present)

    useIsomorphicLayoutEffect(() => {
        isInitialRender.current = false
        latest.present = present

        const renderedKeys = rendered.map(getKey)
        for (const key of exiting.keys()) {
            if (!renderedKeys.includes(key)) exiting.delete(key)
        }
        for (const key of renderedKeys) {
            if (isParentPresent && presentKeys.includes(key)) {
                exiting.delete(key)
            } else if (!exiting.get(key)) {
                exiting.set(key, false)
            }
        }
        // With no children to exit, a propagated exit is done at once.
        isParentPresent || exiting.size || safeToRemove?.()
    }, [rendered, presentKeys.join(" "), isParentPresent])

    /**
     * Fires `onExitComplete` after the commit that removed the exiting
     * children, once their effects have been cleaned up and before new
     * children's effects run.
     */
    useEffect(
        () => () => {
            if (latest.exitDone_) {
                latest.exitDone_ = false
                latest.onExitComplete?.()
            }
        },
        [rendered]
    )

    if (present !== diffed) {
        let next = present.slice()

        for (let i = 0; i < rendered.length; i++) {
            const child = rendered[i]
            if (presentKeys.includes(getKey(child))) continue
            /**
             * Keep an exiting child next to the child it followed.
             */
            const at = i
                ? next.findIndex((c) => getKey(c) === getKey(rendered[i - 1])) +
                  1
                : 0
            next.splice(at, 0, child)
        }

        if (mode === "wait" && next.length > present.length) {
            next = next.filter((child) => !presentKeys.includes(getKey(child)))
        }

        setRendered(next)
        setDiffed(present)
        return null
    }

    const onChildExit = (key: Key) => {
        if (!exiting.has(key)) return
        exiting.set(key, true)
        for (const isDone of exiting.values()) if (!isDone) return

        latest.exitDone_ = true
        forceRender?.()
        /**
         * The children that stay may move once the exiting ones are gone:
         * their layout is snapshotted now, before React changes the DOM
         * (they may not render).
         */
        if (affectsLayout) {
            layout.nodes_.forEach((node) => node.willUpdate?.())
            layout.flush_?.(true)
        }
        /**
         * An update of what's rendered, rather than a value, so a
         * transition render this interrupts keeps the children it adds.
         */
        const done = [...exiting.keys()]
        setRendered((current) => {
            const next = current.filter((c) => !done.includes(getKey(c)))
            for (const child of latest.present) {
                next.some((c) => getKey(c) === getKey(child)) ||
                    next.push(child)
            }
            return next
        })
        propagate && safeToRemove?.()
    }

    return (
        <>
            {rendered.map((child) => {
                const key = getKey(child)
                const isPresent = isParentPresent && presentKeys.includes(key)

                return (
                    <PresenceChild
                        key={key}
                        isPresent={isPresent}
                        initial={
                            isInitialRender.current && !initial
                                ? false
                                : undefined
                        }
                        custom={custom}
                        presenceAffectsLayout={presenceAffectsLayout}
                        mode={mode}
                        anchorX={anchorX}
                        anchorY={anchorY}
                        root={root}
                        layout_={affectsLayout ? layout : undefined}
                        onExitComplete={
                            isPresent ? undefined : () => onChildExit(key)
                        }
                    >
                        {child}
                    </PresenceChild>
                )
            })}
        </>
    )
}
