import { PresenceContext as Context } from "../../context/PresenceContext"
import { loadExitFeature } from "../../motion/features/animation/load-exit"

/**
 * PresenceContext as apps import it. A component that provides it stands
 * in for AnimatePresence, so the feature that runs `exit` animations loads
 * with it, as it does with AnimatePresence.
 *
 * Motion's own code reads the context from context/PresenceContext, which
 * loads nothing.
 *
 * @public
 */
export const PresenceContext = /* @__PURE__ */ (() => (
    loadExitFeature(), Context
))()
