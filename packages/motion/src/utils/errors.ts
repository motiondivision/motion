const message = (msg: string, code?: string) =>
    code
        ? `${msg}. For more information and steps for solving, visit https://motion.dev/troubleshooting/${code}`
        : msg

/**
 * Development-only checks. Every call site sits inside a function, never at
 * module level, so a missing `process` global (plain browser ESM) only
 * matters when a check actually runs.
 */
export function warning(check: boolean, msg: string, code?: string): void {
    if (process.env.NODE_ENV !== "production" && !check) {
        console.warn(message(msg, code))
    }
}

export function invariant(
    check: boolean,
    msg: string,
    code?: string
): asserts check {
    if (process.env.NODE_ENV !== "production" && !check) {
        throw new Error(message(msg, code))
    }
}

const warned = new Set<string>()

export function warnOnce(check: boolean, msg: string, code?: string): void {
    if (check || warned.has(msg)) return
    warned.add(msg)
    console.warn(message(msg, code))
}
