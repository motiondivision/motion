const isCSSVar = (name: string) => name.startsWith("--")

/**
 * Writes a camelCase CSS property or a CSS variable to inline style.
 */
export const setStyle = (element: Element, name: string, value: any) => {
    const { style } = element as HTMLElement
    isCSSVar(name)
        ? style.setProperty(name, value)
        : ((style as any)[name] = value)
}

/**
 * Reads the computed value of a camelCase CSS property or a CSS variable.
 */
export const readStyle = (
    element: Element,
    name: string,
    pseudoElement?: string
): string => {
    const style = window.getComputedStyle(element, pseudoElement)
    return isCSSVar(name) ? style.getPropertyValue(name) : (style as any)[name]
}
