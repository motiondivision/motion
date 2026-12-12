import type { Point } from "motion-utils"

type Linear = [number, number, number, number]

/**
 * The 2D linear part of the transforms between an element's parent space
 * and the page: CSS transforms of its ancestors, or for an SVG child, its
 * parent's screen CTM, which includes the viewBox scale.
 */
function measureParentLinear(element: Element): Linear | undefined {
    let linear: Linear = [1, 0, 0, 1]

    /**
     * Apply a parent's matrix after (outside) those of the parents
     * measured so far.
     */
    const apply = ({ a, b, c, d }: Pick<DOMMatrix, "a" | "b" | "c" | "d">) => {
        const [a2, b2, c2, d2] = linear
        linear = [
            a * a2 + c * b2,
            b * a2 + d * b2,
            a * c2 + c * d2,
            b * c2 + d * d2,
        ]
    }

    for (
        let parent = element.parentElement;
        parent;
        parent = parent.parentElement
    ) {
        if (parent instanceof SVGGraphicsElement) {
            const ctm = parent.getScreenCTM()
            ctm && apply(ctm)
            break
        }

        const { transform } = getComputedStyle(parent)
        if (transform && transform !== "none" && window.DOMMatrix) {
            const matrix = new DOMMatrix(transform)
            if (!matrix.is2D) return
            apply(matrix)
        }
    }

    const [a, b, c, d] = linear
    return a === 1 && !b && !c && d === 1 ? undefined : linear
}

/**
 * Create a `transformPagePoint` that maps page points through the inverse
 * of an element's parent transforms, so a drag inside a scaled or rotated
 * parent, or a scaled SVG viewBox, follows the pointer.
 *
 * Only deltas between mapped points matter, so translation is ignored.
 * The transforms are read once and reused until `reset()`, which drag()
 * calls on each press.
 */
export function createParentTransformPoint(element: Element) {
    let inverse: Linear | undefined | null = null

    const transformPoint = (point: Point): Point => {
        if (inverse === null) {
            const linear = measureParentLinear(element)
            inverse = undefined

            if (linear) {
                const [a, b, c, d] = linear
                const det = a * d - b * c
                if (det && Number.isFinite(det)) {
                    inverse = [d / det, -b / det, -c / det, a / det]
                }
            }
        }

        if (!inverse) return point

        const [a, b, c, d] = inverse
        return { x: a * point.x + c * point.y, y: b * point.x + d * point.y }
    }

    return [transformPoint, () => (inverse = null)] as const
}
