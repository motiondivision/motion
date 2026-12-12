/**
 * The property motion components carry, holding the component or tag they
 * wrap.
 */
export const motionComponentSymbol = /* @__PURE__ */ Symbol.for(
    "motionComponentSymbol"
)

/**
 * True if `component` was made by `motion` / `m` (`motion.div`,
 * `motion.create(Component)` ...).
 */
export const isMotionComponent = (component: unknown): boolean =>
    !!component &&
    (typeof component === "object" || typeof component === "function") &&
    motionComponentSymbol in component

/**
 * The component or tag a motion component wraps, or undefined.
 */
export const unwrapMotionComponent = (component: unknown): any =>
    isMotionComponent(component)
        ? (component as any)[motionComponentSymbol]
        : undefined
