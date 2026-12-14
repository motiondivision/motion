/**
 * Test-only: the modules Motion 15's projection unit tests import
 * (motion-dom/src/projection), mapped onto this package's layout core, so
 * the tests in ./motion15 run unchanged. Every relative import of those
 * files resolves here (see the "projection" project in
 * test/ported/vitest.config.ts).
 *
 * Each export calls the layout core's own code for the same job, with only
 * the argument shapes converted. Motion 15 internals the layout core has no
 * counterpart for throw `motion15Only()`; the tests that use them are
 * listed with the reason in ./unsupported.ts and skipped.
 */
import { frame, frameData } from "../../src/frame"
import { microtask } from "../../src/frame/microtask"
import { springParams } from "../../src/generators/spring"
import {
    moveBox,
    ownTransform,
    relative,
    setAxis,
    transitionOf,
} from "../../src/layout/commit"
import {
    correctedKeys,
    correctRadius,
    correctShadow,
    mixAngles,
    mixRadius,
} from "../../src/layout/correct"
import { refresh } from "../../src/layout/frame"
import {
    Axis,
    axes,
    Box,
    copyBox,
    createBox,
    length,
    ProjectionNode,
} from "../../src/layout/node"
import { isTransformKey } from "../../src/render/node"

export { createBox, frame, frameData }

const motion15Only = (name: string) => () => {
    throw new Error(
        `${name}: Motion 15 internal with no layout core counterpart`
    )
}

/** Geometry */

export const createAxis = (): Axis => createBox().x

export const copyBoxInto = copyBox

export const eachAxis = (callback: (axis: "x" | "y") => void) =>
    axes.forEach(callback)

export const convertBoundingBoxToBox = ({ top, right, bottom, left }: any) => {
    const box = createBox()
    setAxis(box.x, left, right, 0)
    setAxis(box.y, top, bottom, 0)
    return box
}

/** One axis as the x axis of a box (y unused). */
const asBox = (axis: Axis): Box => ({ x: axis, y: createAxis() })

export const translateAxis = (axis: Axis, distance: number) =>
    moveBox(asBox(axis), distance, 0)

/**
 * A box moved by the translate (px or % of its size) of `values`, as a
 * shared animation moves the element it takes over from.
 */
export const transformBox = (box: Box, values: any) =>
    ownTransform(
        box,
        { latestValues: values } as any,
        {
            latestValues: {},
        } as any
    )

export const calcRelativePosition = (
    target: Box,
    layout: Box,
    parent: Box,
    anchor = { x: 0, y: 0 }
) => relative(target, layout, parent, anchor)

export const calcRelativeAxisPosition = (
    target: Axis,
    layout: Axis,
    parent: Axis,
    anchor = 0
) => relative(asBox(target), asBox(layout), asBox(parent), { x: anchor, y: 0 })

const stubVisualElement = () => ({ values: new Map(), latestValues: {} } as any)

const stubNode = () =>
    new ProjectionNode(
        document.createElement("div"),
        stubVisualElement(),
        () => {}
    )

/**
 * Where a node projected relative to its parent is shown: the frame's own
 * update of a node with `rel_`, at the end of its animation.
 */
export const calcRelativeBox = (
    target: Box,
    rel: Box,
    parentBox: Box,
    anchor = { x: 0, y: 0 }
) => {
    const parent = stubNode()
    copyBox(parent.layout_, parentBox)
    const node = stubNode()
    node.parent_ = parent
    node.rel_ = true
    node.anchor_ = anchor
    copyBox(node.relFrom_, rel)
    copyBox(node.relTo_, rel)
    refresh([node])
    copyBox(target, node.target_)
}

export const calcRelativeAxis = (
    target: Axis,
    rel: Axis,
    parent: Axis,
    anchor = 0
) =>
    calcRelativeBox(asBox(target), asBox(rel), asBox(parent), {
        x: anchor,
        y: 0,
    })

export const createDelta = () => ({
    x: { translate: 0, scale: 1, origin: 0, originPoint: 0 },
    y: { translate: 0, scale: 1, origin: 0, originPoint: 0 },
})

export const isNear = motion15Only("isNear")
export const calcAxisDelta = motion15Only("calcAxisDelta")
export const scalePoint = motion15Only("scalePoint")
export const applyPointDelta = motion15Only("applyPointDelta")
export const applyAxisDelta = motion15Only("applyAxisDelta")
export const buildProjectionTransform = motion15Only("buildProjectionTransform")

/** Styles */

export const hasTransform = (values: any) =>
    Object.keys(values).some((key) => isTransformKey(key) && values[key])

export const pixelsToPercent = (pixels: number, axis: Axis) =>
    parseFloat(
        correctRadius("borderTopLeftRadius", pixels, length(axis), 1)!
    ) || 0

export const correctBorderRadius = {
    correct: (value: any, { target }: any) =>
        correctRadius(
            "borderTopLeftRadius",
            value,
            length(target.x),
            length(target.y)
        ) ?? value,
}

export const correctBoxShadow = {
    correct: (value: string, { treeScale, projectionDelta }: any) =>
        correctShadow(
            value,
            projectionDelta.x.scale * treeScale.x,
            projectionDelta.y.scale * treeScale.y
        ),
}

/**
 * The values a shared animation blends from the element it takes over
 * from (`follow`) to the lead, as the frame's projection write blends
 * them: the radii, rotations and skews.
 */
export const mixValues = (target: any, follow: any, lead: any, p: number) => {
    mixAngles(target, follow, lead, p)
    for (const key of correctedKeys.slice(0, 5)) {
        const from = follow[key] ?? follow.borderRadius
        const to = lead[key] ?? lead.borderRadius
        if (from !== undefined || to !== undefined) {
            target[key] = mixRadius(from, to, p)
        }
    }
}

/** Animation */

/**
 * The transition a node of `size` (the square root of its area) animates
 * its layout with: the layout core's own resolution of `mass: "auto"`.
 */
export const resolveAutoMass = (transition: any, size: number) => {
    const node = stubNode()
    node.ve_ = { getProps: () => ({ reducedMotion: "never" }) } as any
    node.transition_ = { layout: transition }
    node.layout_.x.max = node.layout_.y.max = size
    return transitionOf(node as any)[1].layout
}

export const getSpringOptions = (options: any) => ({
    isTimeDefined: springParams(options)[2] !== undefined,
})

export const pointToProgressVelocity = motion15Only("pointToProgressVelocity")

/** Nodes */

export const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

export const nextMicrotask = () =>
    new Promise<void>((resolve) => microtask.postRender(() => resolve()))

export const createTestNode = motion15Only("createTestNode")
export const TestRootNode = motion15Only("TestRootNode")
export const propagateDirtyNodes = motion15Only("propagateDirtyNodes")
export const cleanDirtyNodes = motion15Only("cleanDirtyNodes")
export const nodeGroup = motion15Only("nodeGroup")
