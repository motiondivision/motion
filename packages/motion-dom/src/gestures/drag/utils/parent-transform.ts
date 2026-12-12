import type { TransformPoint } from "motion-utils"

/**
 * Create a `transformPagePoint` that maps page points through the inverse
 * of an element's parent transforms: its ancestors' CSS transforms, or an
 * SVG parent's screen CTM, which includes the viewBox scale. drag() uses
 * it so the element follows the pointer inside a scaled or rotated parent.
 *
 * Only deltas between mapped points matter, so translation is dropped.
 * Returns undefined when there's nothing to map.
 */
export function measureParentTransform(
    element: Element
): TransformPoint | undefined {
    if (!window.DOMMatrix) return

    let matrix = new DOMMatrix()

    for (
        let parent = element.parentElement;
        parent;
        parent = parent.parentElement
    ) {
        const ctm = (parent as unknown as SVGGraphicsElement).getScreenCTM?.()

        if (ctm !== undefined) {
            if (ctm) matrix = DOMMatrix.fromMatrix(ctm).multiply(matrix)
            break
        }

        const { transform } = getComputedStyle(parent)
        if (transform && transform !== "none") {
            matrix = new DOMMatrix(transform).multiply(matrix)
        }
    }

    matrix.e = matrix.f = 0
    if (matrix.isIdentity || !matrix.is2D) return

    const inverse = matrix.inverse()
    if (isNaN(inverse.a)) return

    return (point) => {
        const { x, y } = inverse.transformPoint(point)
        return { x, y }
    }
}
