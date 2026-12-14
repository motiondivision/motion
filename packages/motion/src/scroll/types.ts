import type { AnimationPlaybackControls } from "../animation/types"

/**
 * One point of a target or container: a fraction (`0.5`, `"0.5"`), a name
 * (`"start"`, `"center"`, `"end"`) or a length (`"100px"`, `"50%"`,
 * `"10vh"`, `"10vw"`).
 */
export type ScrollEdge = string | number

/**
 * Where a point of the target meets a point of the container:
 * `"start end"`, `[0, 1]`, or one edge for both.
 */
export type ScrollIntersection = string | number | [ScrollEdge, ScrollEdge]

export type ScrollOffset = ScrollIntersection[]

export interface ScrollInfoOptions {
    /** The scrolling element, default the window. */
    container?: Element | Window | null
    /** Former name of `container`. */
    source?: Element | Window | null
    /** Track this element's movement through the container. */
    target?: Element | null
    /** Default `["start start", "end end"]`. */
    offset?: ScrollOffset
    /** Re-measure when the container's content resizes. */
    trackContentSize?: boolean
    /** Also call back at once when the window resizes (for `scroll()`). */
    sync_?: boolean
}

export interface ScrollOptions extends ScrollInfoOptions {
    /** Default `"y"`. */
    axis?: "x" | "y"
}

export interface AxisScrollInfo {
    /** Scroll position, in px, from the start of the scroll range. */
    current: number
    /** The offset's intersections as scroll positions. */
    offset: number[]
    /** 0 to 1, through `offset`. */
    progress: number
    scrollLength: number
    /** In px per second. */
    velocity: number
    targetOffset: number
    targetLength: number
    containerLength: number
}

export interface ScrollInfo {
    /** When it was measured, in ms. */
    time: number
    x: AxisScrollInfo
    y: AxisScrollInfo
}

export type OnScrollInfo = (info: ScrollInfo) => void

export type OnScroll =
    | ((progress: number, info: ScrollInfo) => void)
    | AnimationPlaybackControls
