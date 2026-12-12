/**
 * What the layout hooks share with the layout feature, without importing
 * it: whether the next layout commit skips its animations, and how to
 * reset every node (set once the feature runs).
 */
export const layoutState: { instant_: boolean; reset_?: VoidFunction } = {
    instant_: false,
}
