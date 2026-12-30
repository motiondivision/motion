type IntersectionHandler = (entry: IntersectionObserverEntry) => void

/**
 * An element's handler, or its handlers once there's more than one, so
 * the usual single handler costs no Set.
 */
type ElementHandlers = IntersectionHandler | Set<IntersectionHandler>

interface SharedObserver {
    observer: IntersectionObserver
    handlers: WeakMap<Element, ElementHandlers>
}

/**
 * Elements observed with the same root and settings share one
 * IntersectionObserver, so many in-view elements don't each make their own.
 * Observers are stored per root, under their serialised settings.
 */
const observers = new WeakMap<
    Element | Document,
    { [key: string]: SharedObserver }
>()

const getObserver = ({
    root,
    ...options
}: IntersectionObserverInit): SharedObserver => {
    const lookupRoot = root || document

    let rootObservers = observers.get(lookupRoot)
    if (!rootObservers) observers.set(lookupRoot, (rootObservers = {}))

    const key = JSON.stringify(options)

    if (!rootObservers[key]) {
        const handlers = new WeakMap<Element, ElementHandlers>()
        rootObservers[key] = {
            handlers,
            observer: new IntersectionObserver(
                (entries) => {
                    for (const entry of entries) {
                        const handler = handlers.get(entry.target)
                        typeof handler === "function"
                            ? handler(entry)
                            : handler?.forEach((h) => h(entry))
                    }
                },
                { root, ...options }
            ),
        }
    }

    return rootObservers[key]
}

export function observeIntersection(
    element: Element,
    options: IntersectionObserverInit,
    handler: IntersectionHandler
) {
    const { observer, handlers } = getObserver(options)
    const current = handlers.get(element)

    if (current) {
        /**
         * Observe the element again, so this handler is told whether it's
         * in view. Handlers already watching it ignore the unchanged entry.
         */
        observer.unobserve(element)
        typeof current === "function"
            ? handlers.set(element, new Set([current, handler]))
            : current.add(handler)
    } else {
        handlers.set(element, handler)
    }

    observer.observe(element)

    return () => {
        const latest = handlers.get(element)

        /**
         * A handler that's no longer the element's, as after the element was
         * observed again, leaves it alone.
         */
        if (
            typeof latest === "function"
                ? latest === handler
                : latest?.delete(handler) && !latest.size
        ) {
            handlers.delete(element)
            observer.unobserve(element)
        }
    }
}
