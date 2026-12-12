/** Reorder built on motion components that fetch drag and layout on demand (WP18). */
import { motion } from "../../motion/async"
import { createReorder } from "./index"

export const Reorder = /* @__PURE__ */ createReorder(motion)
