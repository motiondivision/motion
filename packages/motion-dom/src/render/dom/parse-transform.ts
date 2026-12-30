import { transformPropOrder } from "../utils/keys-transform"

const radToDeg = (rad: number) => (rad * 180) / Math.PI

type MatrixParser = (values: number[]) => number

type MatrixParsers = Record<
    (typeof transformPropOrder)[number],
    number | MatrixParser
>

/**
 * The angle of a vector, from 0 to 360 degrees.
 */
const vectorAngle = (y: number, x: number) => {
    const angle = radToDeg(Math.atan2(y, x))
    return angle < 0 ? angle + 360 : angle
}

const rotate = (v: number[]) => vectorAngle(v[1], v[0])

const matrix2dParsers: MatrixParsers = {
    x: 4,
    y: 5,
    translateX: 4,
    translateY: 5,
    scaleX: 0,
    scaleY: 3,
    scaleZ: () => 1,
    scale: (v) => (Math.abs(v[0]) + Math.abs(v[3])) / 2,
    rotate,
    rotateZ: rotate,
    skewX: (v) => radToDeg(Math.atan(v[1])),
    skewY: (v) => radToDeg(Math.atan(v[2])),
    skew: (v) => (Math.abs(v[1]) + Math.abs(v[2])) / 2,
} as const

const scaleX = (v: number[]) => Math.hypot(v[0], v[1])
const scaleY = (v: number[]) => Math.hypot(v[4], v[5])

const matrix3dParsers: MatrixParsers = {
    x: 12,
    y: 13,
    z: 14,
    translateX: 12,
    translateY: 13,
    translateZ: 14,
    scaleX,
    scaleY,
    scaleZ: (v) => Math.hypot(v[8], v[9], v[10]),
    scale: (v) => (scaleX(v) + scaleY(v)) / 2,
    rotateX: (v) => vectorAngle(v[6], v[5]),
    rotateY: (v) => vectorAngle(-v[2], v[0]),
    rotate,
    rotateZ: rotate,
    skewX: (v) => radToDeg(Math.atan(v[4])),
    skewY: (v) => radToDeg(Math.atan(v[1])),
    skew: (v) => (Math.abs(v[1]) + Math.abs(v[4])) / 2,
} as const

export function defaultTransformValue(name: string): number {
    return name.includes("scale") ? 1 : 0
}

export function parseValueFromTransform(
    transform: string | undefined,
    name: string
): number {
    const match =
        transform !== "none" &&
        transform?.match(/^matrix(3d)?\(([-\d.e\s,]+)\)$/u)

    if (!match) return defaultTransformValue(name)

    const valueParser = (match[1] ? matrix3dParsers : matrix2dParsers)[name]
    /**
     * parseFloat skips leading whitespace and stops at trailing whitespace.
     */
    const values = match[2].split(",").map((v) => parseFloat(v))

    return typeof valueParser === "function"
        ? valueParser(values)
        : values[valueParser]
}

/**
 * While keyframes are read as one batch, nothing writes styles, so an
 * element's computed transform is read once for all of its values, rather
 * than once for each.
 */
let isBatching = false
let lastInstance: HTMLElement | undefined
let lastTransform: string | undefined

export function batchTransformReads(read: VoidFunction) {
    isBatching = true
    try {
        read()
    } finally {
        isBatching = false
        lastInstance = lastTransform = undefined
    }
}

export const readTransformValue = (instance: HTMLElement, name: string) => {
    if (!isBatching || instance !== lastInstance) {
        lastInstance = instance
        lastTransform = getComputedStyle(instance).transform || "none"
    }

    return parseValueFromTransform(lastTransform, name)
}
