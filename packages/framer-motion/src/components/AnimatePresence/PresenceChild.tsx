"use client"

import * as React from "react"
import { useId, useMemo, useRef } from "react"
import {
    PresenceContext,
    type PresenceContextProps,
} from "../../context/PresenceContext"
import type { VisualElement } from "motion-dom"
import { VariantLabels } from "../../motion/types"
import { useConstant } from "../../utils/use-constant"
import { useIsomorphicLayoutEffect } from "../../utils/use-isomorphic-effect"
import { loadExitFeature } from "../../motion/features/animation/load-exit"
import { PopChild } from "./PopChild"

interface PresenceChildProps {
    children: React.ReactElement
    isPresent: boolean
    onExitComplete?: () => void
    initial?: false | VariantLabels
    custom?: any
    presenceAffectsLayout: boolean
    mode: "sync" | "popLayout" | "wait"
    anchorX?: "left" | "right"
    anchorY?: "top" | "bottom"
    root?: HTMLElement | ShadowRoot
}

export const PresenceChild = ({
    children,
    initial,
    isPresent,
    onExitComplete,
    custom,
    presenceAffectsLayout,
    mode,
    anchorX,
    anchorY,
    root
}: PresenceChildProps) => {
    /**
     * Motion components only bundle the feature that runs `exit` animations
     * when they bundle all their features. The rest get it here, before
     * any of them renders inside this component.
     */
    loadExitFeature()

    const presenceChildren = useConstant(newChildrenMap)
    const id = useId()

    /**
     * The outermost motion component within this child. popLayout falls
     * back to its element when the child can't be given a ref, for instance
     * a function component that doesn't forward refs (#2503).
     */
    const popNode = useRef<VisualElement>()

    /**
     * An exit is complete when no `motion` components are left to wait for.
     */
    const checkEmpty = () => {
        if (!isPresent && !presenceChildren.size) onExitComplete?.()
    }

    // Written in a layout effect (not render) so discarded concurrent
    // renders can't leave the ref pointing at uncommitted state.
    const latestCheckEmpty = useRef<VoidFunction>()
    useIsomorphicLayoutEffect(() => {
        latestCheckEmpty.current = checkEmpty
    })

    let context = useMemo((): PresenceContextProps => {
        return {
            id,
            initial,
            isPresent,
            custom,
            onExitComplete: (childId: string) => {
                presenceChildren.set(childId, true)

                if ([...presenceChildren.values()].every(Boolean)) {
                    onExitComplete?.()
                }
            },
            register: (childId: string, node?: VisualElement) => {
                presenceChildren.set(childId, false)
                if (node && node.parent?.presenceContext?.id !== id) {
                    popNode.current = node
                }
                return () => {
                    presenceChildren.delete(childId)
                    latestCheckEmpty.current?.()
                }
            },
        }
    }, [isPresent, presenceChildren, onExitComplete])

    /**
     * If the presence of a child affects the layout of the components around it,
     * we want to make a new context value to ensure they get re-rendered
     * so they can detect that layout change.
     */
    if (presenceAffectsLayout) {
        context = { ...context }
    }

    useMemo(() => {
        presenceChildren.forEach((_, key) => presenceChildren.set(key, false))
    }, [isPresent])

    /**
     * If there's no `motion` components to fire exit animations, we want to remove this
     * component immediately.
     */
    React.useEffect(checkEmpty, [isPresent])

    children = (
        <PopChild pop={mode === "popLayout"} isPresent={isPresent} anchorX={anchorX} anchorY={anchorY} root={root} popNode={popNode}>
            {children}
        </PopChild>
    )

    return (
        <PresenceContext.Provider value={context}>
            {children}
        </PresenceContext.Provider>
    )
}

function newChildrenMap(): Map<string, boolean> {
    return new Map()
}
