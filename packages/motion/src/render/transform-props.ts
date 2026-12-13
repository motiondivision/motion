/**
 * Transform value names in the order they compose into `transform`.
 */
export const transformPropOrder = [
    "transformPerspective",
    "x",
    "y",
    "z",
    "translateX",
    "translateY",
    "translateZ",
    "scale",
    "scaleX",
    "scaleY",
    "scaleZ",
    "rotate",
    "rotateX",
    "rotateY",
    "rotateZ",
    "skew",
    "skewX",
    "skewY",
]

/**
 * CSS transform function names of the keys that differ from them.
 */
export const transformFnNames: Record<string, string> = {
    x: "translateX",
    y: "translateY",
    z: "translateZ",
    transformPerspective: "perspective",
    pathRotation: "rotate",
}

export const transformProps = /* @__PURE__ */ new Set(transformPropOrder)
