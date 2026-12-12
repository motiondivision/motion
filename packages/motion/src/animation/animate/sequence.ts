import { notImplemented } from "../../utils/not-implemented"
import type { AnimationSequence, SequenceOptions } from "../types"
import type { AnimateGroup } from "./group"

/**
 * Plays a sequence. The sequence module provides the implementation.
 */
export const animateSequence = (
    _sequence: AnimationSequence,
    _options?: SequenceOptions
): AnimateGroup => notImplemented("animate(sequence)")
