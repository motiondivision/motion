/**
 * isPrimary is true for every mouse button, so check that a mouse isn't using
 * a secondary one. Every touch point is regarded as its own input, so later
 * concurrent touch points aren't primary.
 *
 * Incomplete PointerEvents, which don't set these, count as primary.
 */
export const isPrimaryPointer = (event: PointerEvent) =>
    event.pointerType === "mouse"
        ? !(event.button > 0)
        : event.isPrimary !== false
