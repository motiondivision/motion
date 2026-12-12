import type { TransformPoint } from "motion-utils"

/**
 * Create a `transformPagePoint` that maps page points through the inverse
 * of an element's parent transforms: its ancestors' CSS transforms, or an
 * SVG parent's screen CTM, which includes the viewBox scale. drag() uses
 * it so the element follows the pointer inside a scaled or rotated parent.
 *
 * Only deltas between mapped points matter, so translation is dropped.
 * Returns undefined when there's nothing to map. The individual CSS
 * `scale` and `rotate` properties aren't read.
 */
export function measureParentTransform(
    element: Element
): TransformPoint | undefined {
    if (!window.DOMMatrix) return

    const matrix = new DOMMatrix()

    for (
        let parent = element.parentElement;
        parent;
        parent = parent.parentElement
    ) {
        const ctm = (parent as unknown as SVGGraphicsElement).getScreenCTM?.()

        if (ctm !== undefined) {
            ctm && matrix.preMultiplySelf(ctm)
            break
        }

        matrix.preMultiplySelf(
            new DOMMatrix(getComputedStyle(parent).transform)
        )
    }

    matrix.e = matrix.f = 0
    const inverse = matrix.inverse()

    return matrix.isIdentity || !inverse.is2D
        ? undefined
        : (point) => {
              const { x, y } = inverse.transformPoint(point)
              return { x, y }
          }
}
