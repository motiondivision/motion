import type { MotionProps } from "../types"

const motionPropNames = /* @__PURE__ */ new Set(
    /* @__PURE__ */ "animate exit variants initial style values transition transformTemplate custom inherit ignoreStrict onUpdate onAnimationStart onAnimationComplete onBeforeLayoutMeasure onHoverStart onHoverEnd onDragStart onDrag onDragEnd onDirectionLock onDragTransitionEnd onMeasureDragConstraints onViewportEnter onViewportLeave viewport globalTapTarget propagate tap pinch attrX attrY attrScale _dragX _dragY".split(
        " "
    )
)

const motionPropPrefixes = /^(while|layout|onTap|onPan|onLayout|onPinch)/

/**
 * True if `key` is a prop Motion handles itself (and so never writes to the
 * DOM).
 */
export const isValidMotionProp = (key: string): boolean =>
    motionPropNames.has(key) ||
    motionPropPrefixes.test(key) ||
    (key.startsWith("drag") && key !== "draggable")

/**
 * The props of a motion component to pass on to the rendered element.
 *
 * - `isDom`: the element is a string tag. Motion props are removed, and
 *   `isValidProp` (from `MotionConfig`), when given, decides the other
 *   props, except event handlers (`on*`), which are always passed.
 * - Custom components get every prop that isn't a Motion prop.
 * - `forwardMotionProps`: Motion props are passed too.
 */
export const filterProps = (
    props: MotionProps & Record<string, any>,
    isDom: boolean,
    forwardMotionProps?: boolean,
    isValidProp?: (key: string) => boolean
): Record<string, any> => {
    const filtered: Record<string, any> = {}

    for (const key in props) {
        if (key === "values" && typeof props.values === "object") continue

        const isMotionProp = isValidMotionProp(key)

        if (
            (forwardMotionProps && isMotionProp) ||
            (!isMotionProp &&
                (!isDom ||
                    !isValidProp ||
                    key.startsWith("on") ||
                    isValidProp(key))) ||
            (props.draggable && key.startsWith("onDrag"))
        ) {
            filtered[key] = props[key]
        }
    }

    return filtered
}
