/**
 * Browser support overrides. `true`/`false` force a feature on or off;
 * `undefined` (the default) asks the browser.
 */
export const supportsFlags = {} as {
    linearEasing?: boolean
    scrollTimeline?: boolean
    viewTimeline?: boolean
    [k: string]: boolean | undefined
}

const supports = (name: "scrollTimeline" | "viewTimeline", global: string) =>
    supportsFlags[name] ??
    (typeof window !== "undefined" && !!(window as any)[global])

/**
 * Whether native `ScrollTimeline` can drive WAAPI animations.
 */
export const supportsScrollTimeline = () =>
    supports("scrollTimeline", "ScrollTimeline")

/**
 * Whether native `ViewTimeline` can drive WAAPI animations.
 */
export const supportsViewTimeline = () =>
    supports("viewTimeline", "ViewTimeline")
