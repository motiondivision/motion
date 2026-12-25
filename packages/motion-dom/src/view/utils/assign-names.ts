import {
    ElementOrSelector,
    resolveElements,
} from "../../utils/resolve-elements"

let nameCount = 0

/**
 * Computed names that we replace with a generated one: no name, the keywords
 * whose name the browser doesn't expose to script, and a generated name that
 * was left behind, which isn't the author's to clean up.
 */
const replacedName = /^(|none|auto|match-element|motion-view-.*)$/

/**
 * The inline styles written for a transition, removed when it ends.
 */
export type WrittenStyles = Array<[element: Element, property: string]>

function writeStyle(
    element: Element,
    property: string,
    value: string,
    written: WrittenStyles
) {
    ;(element as HTMLElement).style?.setProperty(property, value)
    written.push([element, property])
}

/**
 * Resolve a selector/Element to elements and ensure each one carries a
 * `view-transition-name` we can target from script.
 *
 * Author-defined names are reused as-is. Other elements are given a unique
 * generated name, set inline so it's captured.
 *
 * `registry` maps each Element to its name so the same element keeps its name
 * across both captures (before and after the update), which is what allows a
 * persistent element to animate as a single `group` layer.
 *
 * `forcedNames` are for the new end of a paired morph: each element gets the
 * matching name from the old end (by index) so the two share one layer. An
 * element with no counterpart gets a fresh name, so it animates as a newcomer.
 *
 * `className` is a `view-transition-class`, so authors can target the layers
 * from CSS. `group` is a `view-transition-group`, so layers reconstruct the DOM
 * hierarchy (`contain`) or stay flat (`none`). When a nesting element clips, its
 * name is added to `clipChildren`, so the caller can clip its nested children
 * through the whole transition as the live DOM does. Browsers without nested
 * view-transition groups ignore it.
 */
export function assignViewTransitionNames(
    definition: ElementOrSelector,
    registry: Map<Element, string>,
    written: WrittenStyles,
    forcedNames?: string[],
    className?: string,
    group?: string,
    clipChildren?: Set<string>
): string[] {
    const elements = resolveElements(definition)

    /**
     * Read every current name up front, before assigning any, so the writes
     * below don't force a style recalc per element.
     */
    const currentNames = elements.map((element) =>
        forcedNames || registry.has(element)
            ? ""
            : getComputedStyle(element).getPropertyValue("view-transition-name")
    )

    return elements.map((element, i) => {
        let name = registry.get(element)
        if (name) return name

        name = currentNames[i]
        if (replacedName.test(name)) {
            name = forcedNames?.[i] ?? `motion-view-${nameCount++}`
            writeStyle(element, "view-transition-name", name, written)
        }
        registry.set(element, name)

        if (className) {
            writeStyle(element, "view-transition-class", className, written)
        }

        if (group) {
            writeStyle(element, "view-transition-group", group, written)

            if (group !== "none") {
                const { overflowX, overflowY } = getComputedStyle(element)
                if (overflowX !== "visible" || overflowY !== "visible") {
                    clipChildren?.add(name)
                }
            }
        }

        return name
    })
}

/**
 * Remove the styles we wrote. Author-defined names are never in `written`.
 */
export const releaseViewTransitionStyles = (written: WrittenStyles) =>
    written.forEach(([element, property]) =>
        (element as HTMLElement).style?.removeProperty(property)
    )
