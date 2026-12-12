/**
 * The scope (from `scopeMotion`) that collects work started now. Any object
 * with `add`/`delete` works, a `Set` included.
 */
export interface ActiveScope {
    add(cleanup: VoidFunction): unknown
    delete(cleanup: VoidFunction): unknown
}

let active: ActiveScope | undefined

export const getActiveScope = () => active

/**
 * Runs `callback` with `scope` active (`undefined`: outside any scope).
 */
export const runInScope = <T>(
    scope: ActiveScope | undefined,
    callback: () => T
): T => {
    const prev = active
    active = scope
    try {
        return callback()
    } finally {
        active = prev
    }
}

/**
 * Returns `callback` bound to the scope active now, so work it starts
 * later (gesture or timer callbacks) is collected by the same scope.
 */
export const bindToScope = <F extends (...args: any[]) => any>(
    callback: F
): F => {
    const scope = active
    return scope
        ? (((...args: any[]) =>
              runInScope(scope, () => callback(...args))) as F)
        : callback
}

/**
 * Registers `cleanup` with the active scope, which runs it once when it
 * stops. Returns a function that runs it now (once) and unregisters it.
 */
export const addToScope = (cleanup: VoidFunction): VoidFunction => {
    const scope = active
    let done: boolean
    const run = () => {
        if (!done) {
            done = true
            scope?.delete(run)
            cleanup()
        }
    }
    scope?.add(run)
    return run
}
