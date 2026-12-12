import * as React from "react"
import { createElement, type ReactNode } from "react"
import { resolveMiniKeyframes } from "../../animation/mini/start"
import { getValueTransition } from "../../animation/transition"
import type {
    AnimationPlaybackControls,
    DOMKeyframesDefinition,
    Transition,
} from "../../animation/types"
import { readStyle } from "../../animation/waapi/style"
import { noop } from "../../utils/noop"
import { toViewControls } from "../../view/controls"
import { mergeTransition, toFadeTiming, toViewTiming } from "../../view/timing"

export type ViewAnimationType = "enter" | "exit" | "update" | "share"

export type ViewValues = DOMKeyframesDefinition & { transition?: Transition }

export type ViewDefinition = ViewValues | ((types: string[]) => ViewValues)

export interface AnimateViewProps {
    children?: ReactNode
    /** Pairs this view with another of the same name (shared element). */
    name?: string
    /** Default transition of every animation (`layout`: size/position). */
    transition?: Transition
    enter?: ViewDefinition
    exit?: ViewDefinition
    update?: ViewDefinition
    share?: ViewDefinition
    onAnimationStart?: (
        animation: AnimationPlaybackControls,
        type: ViewAnimationType
    ) => void
    onAnimationComplete?: (type: ViewAnimationType) => void
    [key: string]: any
}

interface PseudoElement {
    animate(
        keyframes: Keyframe[] | PropertyIndexedKeyframes,
        options: any
    ): Animation
    getAnimations(): Animation[]
}

interface ViewTransitionInstance {
    name: string
    group: PseudoElement
    imagePair: PseudoElement
    old: PseudoElement
    new: PseudoElement
}

/**
 * Animates its children with React's `<ViewTransition>` (React 19.3+):
 * the browser's view transition animations play with Motion transitions,
 * or are replaced by the values given for each type of change.
 */
export const AnimateView = ({
    transition = {},
    onAnimationStart,
    onAnimationComplete,
    enter,
    exit,
    update,
    share,
    ...props
}: AnimateViewProps) => {
    const ViewTransition = (React as any).ViewTransition
    if (!ViewTransition) {
        throw new Error("AnimateView requires React 19.3 or later")
    }
    const definitions = { enter, exit, update, share }

    const handler =
        (type: ViewAnimationType) =>
        (instance: ViewTransitionInstance, types: string[]) => {
            let values = definitions[type]
            if (typeof values === "function") values = values(types)
            const { transition: own, ...keyframes }: ViewValues = values || {}
            const options = mergeTransition(transition, own)
            const timing = toViewTiming(options)
            const layoutTiming = toViewTiming(
                mergeTransition(options, options.layout)
            )
            const fadeTiming = toFadeTiming(options, timing)
            const isCustom = Object.keys(keyframes).length > 0
            const isNew = type === "enter"
            const animations: Animation[] = []
            const play = (animation: Animation, timing: any) => {
                animation.effect!.updateTiming(timing)
                animations.push(animation)
            }

            for (const pseudo of [
                instance.group,
                instance.imagePair,
                instance.old,
                instance.new,
            ]) {
                for (const animation of pseudo.getAnimations()) {
                    pseudo === instance.group
                        ? play(animation, layoutTiming)
                        : isCustom
                        ? animation.cancel()
                        : play(animation, fadeTiming)
                }
            }

            /**
             * Custom values replace the crossfade on the image that enters
             * (new) or leaves (old).
             */
            const html = document.documentElement
            const pseudoElement = `::view-transition-${isNew ? "new" : "old"}(${
                instance.name
            })`
            for (const key in keyframes) {
                animations.push(
                    html.animate(
                        {
                            [key]: resolveMiniKeyframes(
                                html,
                                key,
                                (keyframes as any)[key],
                                (): any =>
                                    key === "opacity"
                                        ? +!isNew
                                        : readStyle(html, key, pseudoElement)
                            ),
                        },
                        {
                            ...toViewTiming(getValueTransition(options, key)!),
                            fill: "both",
                            pseudoElement,
                        }
                    )
                )
            }

            const controls = toViewControls(animations)
            let interrupted: boolean | undefined
            onAnimationStart?.(controls as any, type)
            controls.finished.then(
                () => interrupted || onAnimationComplete?.(type),
                noop
            )

            /**
             * React cleans up when the transition ends or is interrupted.
             * An interrupted one doesn't report completion.
             */
            return () => {
                if (animations.some((a) => a.playState !== "finished")) {
                    interrupted = true
                    animations.forEach((a) => a.cancel())
                }
            }
        }

    return createElement(
        ViewTransition,
        {
            ...props,
            onEnter: handler("enter"),
            onExit: handler("exit"),
            onUpdate: handler("update"),
            onShare: handler("share"),
        },
        props.children
    )
}
