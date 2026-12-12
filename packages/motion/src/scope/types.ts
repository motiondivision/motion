import type { Transition } from "../animation/types"
import type { ActiveScope } from "./current"

export type MotionScopeState = "active" | "stopped" | "cancelled"

/**
 * Runs with the scope. Its return function, if any, runs whenever the
 * scope's work is torn down (stop, cancel, refresh, media change).
 */
export type ScopeSetup = (scope: MotionScope) => void | (() => void)

export interface ScopeOptions {
    /** Default transition of every `animate` and `animateLayout` call. */
    transition?: Transition
    /**
     * Setup runs only while this media query (or shorthand) matches, or
     * while any of these named conditions match.
     */
    matchMedia?: string | Record<string, string>
}

export interface MotionScope {
    readonly state: MotionScopeState
    /**
     * Each named condition's state as of the last setup run (`matches`
     * for a string `matchMedia`).
     */
    readonly media: Record<string, boolean>
    run<T>(callback: () => T): T
    bind<F extends (...args: any[]) => any>(callback: F): F
    ignore<T>(callback: () => T): T
    stop(): void
    cancel(): void
    refresh(): void
}

/**
 * The work list of a scope while it collects: its cleanups, plus what
 * collected functions read from `getActiveScope()`: the `root` that
 * selectors resolve in, the default `transition`, and `track_`, which
 * `resolveElements` calls with what it resolved so `cancel()` can restore
 * their inline styles.
 */
export interface ScopeWork extends ActiveScope {
    root?: Element
    transition?: Transition
    track_?: (elements: Element[]) => void
}
