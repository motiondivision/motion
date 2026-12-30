/**
 * The events that end a press.
 */
export const pressEndEvents = ["pointerup", "pointercancel"]

/**
 * Add `handler` for each of `events`, and return a function that removes it.
 */
export function listen(
    target: EventTarget,
    events: string[],
    handler: (event: any) => void,
    options: AddEventListenerOptions
): VoidFunction {
    events.forEach((name) => target.addEventListener(name, handler, options))

    return () =>
        events.forEach((name) =>
            target.removeEventListener(name, handler, options)
        )
}
