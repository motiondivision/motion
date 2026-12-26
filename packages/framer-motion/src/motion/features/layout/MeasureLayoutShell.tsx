"use client"

import { getFeatureDefinitions, type VisualElement } from "motion-dom"
import { Component, useContext } from "react"
import { usePresence } from "../../../components/AnimatePresence/use-presence"
import { LayoutGroupContext } from "../../../context/LayoutGroupContext"
import { SwitchLayoutGroupContext } from "../../../context/SwitchLayoutGroupContext"
import { MotionProps } from "../../types"
import type { MeasureProps } from "./MeasureLayout"

/**
 * Each mounted component's shell, to attach it to a projection node made
 * after it mounted.
 */
export const measurers = new WeakMap<VisualElement, { attach: VoidFunction }>()

/**
 * The methods of the layout feature's MeasureLayout. Looked up on each
 * call, as the shell mounts before the feature arrives. The feature holds
 * the class and not its prototype: reading a property as a module loads
 * would stop bundlers from dropping the feature when it's unused.
 */
const getLifecycle = () => getFeatureDefinitions().layout?.Lifecycle?.prototype

/**
 * The React side of layout animations for a component that fetches the
 * layout feature. React only gives a class component the chance to
 * measure before a layout changes, and a component can't gain one without
 * rendering again, so the class is here from the first render. What it
 * does with a projection node arrives with the code that makes the node:
 * each method here runs MeasureLayout's method of the same name.
 */
class MeasureLayoutShell extends Component<MeasureProps> {
    takeOver?: VoidFunction
    node?: VisualElement["projection"]

    componentDidMount() {
        measurers.set(this.props.visualElement, this)
        this.attach()
        this.release()
    }

    attach() {
        getLifecycle()?.attach.call(this)
    }

    getSnapshotBeforeUpdate(prevProps: MeasureProps) {
        return getLifecycle()?.getSnapshotBeforeUpdate.call(this, prevProps) || null
    }

    componentDidUpdate() {
        getLifecycle()?.componentDidUpdate.call(this)
        this.release()
    }

    /**
     * Without a node there's no layout animation to hold an exit for. That's
     * so before the feature arrives, and for a component with only `drag`.
     * AnimatePresence notes which children are exiting after this commit,
     * so tell it once the commit is over.
     */
    release() {
        this.node ||
            this.props.isPresent ||
            queueMicrotask(() => this.safeToRemove())
    }

    /**
     * Forgotten, so a node made later isn't set up from the props of a
     * component that no longer has a layout to measure.
     */
    componentWillUnmount() {
        measurers.delete(this.props.visualElement)
        getLifecycle()?.componentWillUnmount.call(this)
    }

    safeToRemove() {
        this.props.safeToRemove?.()
    }

    render() {
        return null
    }
}

export function MeasureLayout(
    props: MotionProps & { visualElement: VisualElement }
) {
    const [isPresent, safeToRemove] = usePresence()
    const layoutGroup = useContext(LayoutGroupContext)

    return (
        <MeasureLayoutShell
            {...props}
            layoutGroup={layoutGroup}
            switchLayoutGroup={useContext(SwitchLayoutGroupContext)}
            isPresent={isPresent}
            safeToRemove={safeToRemove}
        />
    )
}
