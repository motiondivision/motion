import { AnyResolvedKeyframe } from "../types"

export type CSSVariableName = `--${string}`

export type CSSVariableToken = `var(${CSSVariableName})`

const checkStringStartsWith =
    <T extends string>(token: string) =>
    (key?: AnyResolvedKeyframe | null): key is T =>
        typeof key === "string" && key.startsWith(token)

export const isCSSVariableName =
    /*@__PURE__*/ checkStringStartsWith<CSSVariableName>("--")

const stripComments = (value: string) => value.replace(/\/\*[\s\S]*?\*\//g, "")

/**
 * Accept the same variable tokens as the complex value parser. Otherwise a
 * standalone token can be passed back to the complex mixer recursively.
 * Capture the name and the entire fallback, including nested functions.
 */
const singleCssVariableRegex =
    /^var\s*\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\((?:[^()]|\([^()]*\))*\))*))?\)$/iu

export function matchCSSVariable(value: string) {
    return singleCssVariableRegex.exec(stripComments(value).trim())
}

export const isCSSVariableToken = (value?: string): value is CSSVariableToken =>
    typeof value === "string" &&
    (singleCssVariableRegex.test(value.trim()) ||
        (value.includes("/*") && !!matchCSSVariable(value)))

/**
 * Check for variables anywhere in a value, including inside calc().
 */
export function containsCSSVariable(
    value?: AnyResolvedKeyframe | null
): boolean {
    return (
        typeof value === "string" && /var\s*\(\s*--/i.test(stripComments(value))
    )
}
