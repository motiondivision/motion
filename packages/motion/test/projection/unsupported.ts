/**
 * Motion 15 projection unit tests (./motion15) that can't run against the
 * layout core, by test name, with the reason. test/projection/setup.ts
 * skips them; every other test in ./motion15 must pass.
 */
const deltaModel =
    "Motion 15's delta model (translate, scale, origin, originPoint): the layout core projects each axis through one S * p + T map, worked out inline in layout/frame update()"
const nodeInternals =
    "Motion 15's projection node internals (the instance hooks, dirty flags, deltas, node walk, NodeStack objects and options object), which the layout core doesn't have. Motion 15's projection pages cover the behaviour"
const transformString =
    "the exact string of Motion 15's transform builder (trailing spaces, translate3d for z): the layout core writes its own transform string, checked by Motion 15's projection pages"
const registry =
    "Motion 15's scale corrector registry: the layout core corrects border radius and box shadow itself, with no registry"

export const unsupported: Record<string, string> = {
    // geometry
    "Correctly indicate when the provided value is within maxDistance of the provided target":
        deltaModel,
    "Correctly calculate the a delta that, when applied to source, will make it the same as target":
        deltaModel,
    "Accepts a custom origin": deltaModel,
    "correctly scales a point based on a factor and an originPoint": deltaModel,
    "correctly applies a delta to a point": deltaModel,
    "correctly applies a delta to a point with an additional boxScale":
        deltaModel,
    "correctly applies a delta to an axis": deltaModel,
    "correctly applies a delta to an axis with an additional boxScale":
        deltaModel,

    // styles
    "Returns 'none' when no transform required": transformString,
    "Creates the expected transform for the provided arguments":
        transformString,
    "Applies rotateZ (#2611)": transformString,
    "Doesn't apply unneccessary translation": transformString,
    "Doesn't apply unneccessary tree scale": transformString,
    "Combines tree scale correction and element scale when there's no rotation":
        transformString,
    "Doesn't apply a scale when the tree scale is all there is to correct":
        transformString,
    "Keeps a scale inside a scaled tree when the delta is the identity":
        transformString,
    "Writes a 2D translate when there's no z, so elements aren't promoted to their own layers":
        transformString,
    "Keeps translate3d when z is set": transformString,
    "Correctly scale box shadow with CSS variables":
        "its second half asserts a Motion 15 bug: a list of shadows is left uncorrected (its own TODO says it only supports one). The layout core corrects every shadow in the list, and the first half (one shadow with a CSS variable) passes when run alone",
    "Parses an unchanged shadow once across frames":
        "spies on a CommonJS module export (jest.spyOn of require()), which ES modules don't allow",
    "starts empty until projection is loaded": registry,
    "loading the projection node registers the default correctors": registry,
    "loading the projection node doesn't overwrite user correctors": registry,

    // animation
    "a curved path takes the velocity along its chord":
        "the layout core works out a curved path's velocity inline (layout/commit kickFrom), with no pointToProgressVelocity",

    // nodes
    "If a child updates layout, and parent has scale, parent resetsTransform during measurement":
        nodeInternals,
    "If a child updates layout, parent doesn't resetsTransform during measurement if it has no projection transform":
        nodeInternals,
    "Subtrees with updated targets propagate isProjectionDirty to children":
        nodeInternals,
    "Releases a layoutId's stack once its last member unmounts": nodeInternals,
    "Keeps a layoutId's stack for a replacement mounted in the same commit":
        nodeInternals,
    "A node finds its layoutId's new stack once the old one is released":
        nodeInternals,
    "Shared layout animation applies the node's own scale once": nodeInternals,
    "keeps the options it isn't given": nodeInternals,
    "turns crossfade back on when it's given as undefined": nodeInternals,
    "promoting a node with a transition keeps crossfade disabled":
        nodeInternals,
    "not a node with no part in layout": nodeInternals,
    "a node with %p, and its ancestors": nodeInternals,
    "a node whose component has onBeforeLayoutMeasure, which every update calls":
        nodeInternals,
    "ancestors that mount after the node, as React's do": nodeInternals,
    "a node from when it's given a layout option": nodeInternals,
    "a node from when it's told its layout will update": nodeInternals,
    "a node that joins once an update has started has its rotation reset, as the update's start does for the rest":
        nodeInternals,
    "not a node with no part in layout that unmounts and mounts again":
        nodeInternals,
    "a node until it unmounts, and again when it mounts": nodeInternals,
    "runs what's scheduled to update and render, without waiting for a frame":
        nodeInternals,
    "ends a frame that was left processing":
        "the frame loop catches errors thrown by callbacks, so no frame is left processing; frameData.isProcessing set from outside means an outside driver runs the frame",
}
