/**
 * The WAAPI animations of the running view transition: those on a
 * `::view-transition-*` pseudo-element of the document element.
 */
export const getViewAnimations = (): Animation[] =>
    typeof document === "undefined"
        ? []
        : document
              .getAnimations()
              .filter(
                  (animation) =>
                      animation.effect &&
                      getViewAnimationLayerInfo(
                          (animation.effect as KeyframeEffect).pseudoElement
                      )
              )

/**
 * `"::view-transition-group(card)"` -> `{ layer: "card", type: "group" }`.
 * Likewise for `image-pair`, `old` and `new`; `null` for anything else.
 */
export const getViewAnimationLayerInfo = (
    pseudoElement?: string | null
): { layer: string; type: string } | null => {
    const match = /^::view-transition-(group|image-pair|old|new)\((.+)\)$/.exec(
        pseudoElement || ""
    )
    return match && { layer: match[2], type: match[1] }
}
