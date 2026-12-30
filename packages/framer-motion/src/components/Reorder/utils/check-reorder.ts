import { mixNumber } from "motion-dom"
import { Axis, moveItem, Point } from "motion-utils"
import { ItemData, ReorderAxis } from "../types"

export function checkReorder<T>(
    order: ItemData<T>[],
    value: T,
    offset: Point,
    velocity: Point,
    axis: ReorderAxis,
    direction: "ltr" | "rtl" = "ltr"
): ItemData<T>[] {
    const index = order.findIndex((item) => item.value === value)

    if (index === -1) return order

    if (axis === "xy") {
        const { layout } = order[index]
        const point = {
            x: center(layout.x) + offset.x,
            y: center(layout.y) + offset.y,
        }
        const targetLine = nearest(getLines(order), (line) =>
            Math.max(line.min - point.y, 0, point.y - line.max)
        )

        if (!targetLine.items.includes(order[index])) {
            return moveToLine(order, index, point.x, targetLine, direction)
        }

        let target = index
        let shortest = distanceToBox(point, layout)

        order.forEach((item, i) => {
            const distance = distanceToBox(point, item.layout)
            if (distance < shortest) {
                target = i
                shortest = distance
            }
        })

        return target === index
            ? order
            : moveItem(order, index, index + Math.sign(target - index))
    }

    const step = Math.sign(velocity[axis])
    const nextItem = order[index + step]

    if (!nextItem) return order

    const { min, max } = order[index].layout[axis]
    const edge = (step > 0 ? max : min) + offset[axis]

    return (edge - center(nextItem.layout[axis])) * step > 0
        ? moveItem(order, index, index + step)
        : order
}

/**
 * The index a key takes `order[index]` to, or -1 if there's nowhere to go,
 * `key` being its index in Up, Left, Down, Right, Home, End. Left and Right
 * go along the order (swapped in RTL). On the "xy" axis, Up and Down go to
 * the row above or below, to the item there nearest across. Home and End
 * go to either end.
 */
export function keyTarget<T>(
    order: ItemData<T>[],
    index: number,
    key: number,
    axis: ReorderAxis,
    isRTL: boolean
) {
    const step = key > 1 !== !!(key % 2 && isRTL) ? 1 : -1
    let target = key > 3 ? (key - 4) * (order.length - 1) : index + step

    if (axis === "xy" && key < 4 && !(key % 2) && index > -1) {
        /**
         * Rows top to bottom as drawn, which isn't their order with
         * flex-wrap: wrap-reverse.
         */
        const lines = getLines(order).sort((a, b) => a.min - b.min)
        const line =
            lines[
                lines.findIndex(({ items }) => items.includes(order[index])) +
                    step
            ]

        target = line
            ? order.indexOf(
                  nearest(line.items, (item) =>
                      Math.abs(
                          center(item.layout.x) - center(order[index].layout.x)
                      )
                  )
              )
            : -1
    }

    return index > -1 && target !== index && order[target] ? target : -1
}

const center = ({ min, max }: Axis) => mixNumber(min, max, 0.5)

/**
 * The first item with the smallest `distance`.
 */
const nearest = <T>(items: T[], distance: (item: T) => number) =>
    items.reduce((closest, item) =>
        distance(item) < distance(closest) ? item : closest
    )

interface Line<T> {
    items: ItemData<T>[]
    min: number
    max: number
}

function getLines<T>(order: ItemData<T>[]) {
    const lines: Line<T>[] = []

    order.forEach((item) => {
        const { min, max } = item.layout.y
        const line = lines[lines.length - 1]

        if (!line || min >= line.max || max <= line.min) {
            lines.push({ items: [item], min, max })
        } else {
            line.items.push(item)
            line.min = Math.min(line.min, min)
            line.max = Math.max(line.max, max)
        }
    })

    return lines
}

function moveToLine<T>(
    order: ItemData<T>[],
    index: number,
    x: number,
    line: Line<T>,
    direction: "ltr" | "rtl"
) {
    const before = line.items.find((item) => {
        const itemCenter = center(item.layout.x)
        return direction === "ltr" ? x < itemCenter : x > itemCenter
    })
    let target = before
        ? order.indexOf(before)
        : order.indexOf(line.items[line.items.length - 1]) + 1

    // Moving the item out shifts those after it back one
    if (target > index) target--

    return target === index ? order : moveItem(order, index, target)
}

function distanceToBox(point: Point, box: ItemData<unknown>["layout"]) {
    const x = Math.max(box.x.min - point.x, 0, point.x - box.x.max)
    const y = Math.max(box.y.min - point.y, 0, point.y - box.y.max)
    return x * x + y * y
}
