/**
 * Public type names (as Motion 15 exports them) for React types the rest
 * of the source declares under other names or inline. Types only.
 */
import type { MotionValue } from "../value/index"
import type { FeatureBundle } from "./features/definitions"
import type { DragControlsOptions } from "./gestures/drag-controls"
import type { Cycle } from "./hooks/use-cycle"

export type CycleState<T> = [T, Cycle]

export interface ScrollMotionValues {
    scrollX: MotionValue<number>
    scrollY: MotionValue<number>
    scrollXProgress: MotionValue<number>
    scrollYProgress: MotionValue<number>
}

/** A function that loads a feature bundle, for `LazyMotion`. */
export type LazyFeatureBundle = () => Promise<FeatureBundle>

export type DragControlOptions = DragControlsOptions
