import { releaseElement, visualElementStore } from "../render/store"
import { resolveElements } from "../utils/resolve-elements"
import { getActiveScope, runInScope } from "./current"
import { toMediaQuery } from "./media"
import type {
    MotionScope,
    MotionScopeState,
    ScopeOptions,
    ScopeSetup,
    ScopeWork,
} from "./types"

type Root = Element | string | null | undefined

/**
 * Collects the animations, gestures, observers and timers started while
 * `setup` (or a `run`/`bind` callback) runs, so they can be stopped (or
 * cancelled, restoring inline styles) together.
 */
export function scopeMotion(
    setup?: ScopeSetup,
    options?: ScopeOptions
): MotionScope
export function scopeMotion(
    root: Root,
    setup?: ScopeSetup,
    options?: ScopeOptions
): MotionScope
export function scopeMotion(a?: any, b?: any, c?: any): MotionScope {
    const hasRoot = a === null || typeof a === "string" || !!a?.nodeType
    const setup: ScopeSetup | undefined = hasRoot ? b : a
    const { transition, matchMedia }: ScopeOptions = (hasRoot ? c : b) || {}
    const elements = new Map<Element, string | null>()
    const work = new Set<VoidFunction>() as Set<VoidFunction> & ScopeWork
    work.root = hasRoot ? resolveElements(a)[0] : undefined
    work.transition = transition
    work.track_ = (resolved) => {
        for (const element of resolved) {
            !element ||
                elements.has(element) ||
                elements.set(element, element.getAttribute("style"))
        }
    }
    const outer = getActiveScope()
    const conditions =
        typeof matchMedia === "string" ? { matches: matchMedia } : matchMedia
    const lists: Array<[string, MediaQueryList]> = []
    let state: MotionScopeState = "active"
    let media: Record<string, boolean> = {}
    let cleanup: void | VoidFunction
    let pending: boolean | undefined

    const read = () => {
        const next: Record<string, boolean> = {}
        for (const [name, list] of lists) next[name] = list.matches
        return next
    }

    const setUp = () => {
        media = read()
        if (!lists.length || Object.values(media).some(Boolean)) {
            cleanup = runInScope(work, () => setup?.(scope))
        }
    }

    const tearDown = (restore?: boolean) => {
        const cleanups = Array.from(work)
        work.clear()
        for (const stop of cleanups) stop()
        cleanup && cleanup()
        cleanup = undefined
        if (restore) {
            elements.forEach((style, element) => {
                if (visualElementStore.has(element)) {
                    releaseElement(element)
                    style === null
                        ? element.removeAttribute("style")
                        : element.setAttribute("style", style)
                }
            })
            elements.clear()
        }
    }

    /**
     * Media changes in one task (several conditions at once) rebuild once.
     */
    const onChange = () => {
        pending ||
            queueMicrotask(() => {
                pending = false
                const next = read()
                if (
                    state === "active" &&
                    lists.some(([name]) => next[name] !== media[name])
                ) {
                    tearDown(true)
                    setUp()
                }
            })
        pending = true
    }

    const start = () => {
        state = "active"
        outer?.add(cancel)
        if (conditions && typeof window !== "undefined" && window.matchMedia) {
            for (const name in conditions) {
                const list = window.matchMedia(toMediaQuery(conditions[name]))
                list.addEventListener("change", onChange)
                lists.push([name, list])
            }
        }
        setUp()
    }

    const end = (next: MotionScopeState, restore?: boolean) => {
        state = next
        tearDown(restore)
        for (const [, list] of lists) {
            list.removeEventListener("change", onChange)
        }
        lists.length = 0
        outer?.delete(cancel)
    }

    const run = <T>(callback: () => T): T =>
        state === "active" ? runInScope(work, callback) : callback()

    function cancel() {
        state === "cancelled" || end("cancelled", true)
    }

    const scope: MotionScope = {
        get state() {
            return state
        },
        get media() {
            return media
        },
        run,
        bind: ((callback: (...args: any[]) => any) =>
            (...args: any[]) =>
                run(() => callback(...args))) as MotionScope["bind"],
        ignore: (callback) => runInScope(undefined, callback),
        stop: () => {
            state === "active" && end("stopped")
        },
        cancel,
        refresh: () => {
            end(state, true)
            start()
        },
    }

    start()
    return scope
}
