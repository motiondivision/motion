/**
 * The global drag lock, one flag per axis. Every drag gesture (Motion's
 * own and Motion+'s) takes it for the axes it moves, so nested or
 * competing gestures don't move at the same time.
 */
const held = { x: false, y: false }

/**
 * Takes the lock for `axis` (`true`: both axes). Returns a function that
 * releases it (calling it twice is harmless), or `null` if a conflicting
 * lock is held.
 */
export const setDragLock = (axis: "x" | "y" | true): VoidFunction | null => {
    const x = axis !== "y"
    const y = axis !== "x"
    if ((x && held.x) || (y && held.y)) return null
    if (x) held.x = true
    if (y) held.y = true
    let open = true
    return () => {
        if (open) {
            open = false
            if (x) held.x = false
            if (y) held.y = false
        }
    }
}

/**
 * Whether any drag lock is held.
 */
export const isDragActive = () => held.x || held.y

/**
 * Elements being pinched, and how many pinches have started. While any
 * pinch runs, drag gestures follow the pinch instead of the pointer.
 */
export const pinching = {
    elements_: /* @__PURE__ */ new Set<Element>(),
    count_: 0,
}
