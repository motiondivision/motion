import { Axis, AxisDelta, Box, Delta, Point } from "motion-utils"
import { mixNumber } from "../../utils/mix/number"
import { ResolvedValues } from "../../render/types"

const SCALE_PRECISION = 0.0001
const TRANSLATE_PRECISION = 0.01

export function calcLength(axis: Axis) {
    return axis.max - axis.min
}

export function isNear(
    value: number,
    target: number,
    maxDistance: number
): boolean {
    return Math.abs(value - target) <= maxDistance
}

export function calcAxisDelta(
    delta: AxisDelta,
    source: Axis,
    target: Axis,
    origin: number = 0.5
) {
    const originPoint = mixNumber(source.min, source.max, origin)
    const scale = calcLength(target) / calcLength(source)
    const translate = mixNumber(target.min, target.max, origin) - originPoint

    /**
     * A scale or translate too small to see, or NaN from an empty box,
     * snaps to none.
     */
    delta.scale =
        scale < 1 - SCALE_PRECISION || scale > 1 + SCALE_PRECISION ? scale : 1
    delta.translate =
        Math.abs(translate) > TRANSLATE_PRECISION ? translate : 0
    delta.origin = origin
    delta.originPoint = originPoint
}

export function calcBoxDelta(
    delta: Delta,
    source: Box,
    target: Box,
    origin?: ResolvedValues
): void {
    calcAxisDelta(delta.x, source.x, target.x, origin?.originX as number)
    calcAxisDelta(delta.y, source.y, target.y, origin?.originY as number)
}

export function calcRelativeAxis(
    target: Axis,
    relative: Axis,
    parent: Axis,
    anchor: number = 0
) {
    const anchorPoint = anchor
        ? mixNumber(parent.min, parent.max, anchor)
        : parent.min
    target.min = anchorPoint + relative.min
    target.max = target.min + calcLength(relative)
}

export function calcRelativeBox(
    target: Box,
    relative: Box,
    parent: Box,
    anchor?: Point
) {
    calcRelativeAxis(target.x, relative.x, parent.x, anchor?.x)
    calcRelativeAxis(target.y, relative.y, parent.y, anchor?.y)
}

export function calcRelativeAxisPosition(
    target: Axis,
    layout: Axis,
    parent: Axis,
    anchor: number = 0
) {
    const anchorPoint = anchor
        ? mixNumber(parent.min, parent.max, anchor)
        : parent.min
    target.min = layout.min - anchorPoint
    target.max = target.min + calcLength(layout)
}

export function calcRelativePosition(
    target: Box,
    layout: Box,
    parent: Box,
    anchor?: Point
) {
    calcRelativeAxisPosition(target.x, layout.x, parent.x, anchor?.x)
    calcRelativeAxisPosition(target.y, layout.y, parent.y, anchor?.y)
}
