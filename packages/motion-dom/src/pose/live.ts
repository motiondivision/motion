import type { PoseLayout } from "./pose"

/**
 * Every layout that `pose()` made and hasn't stopped, so that
 * `animateLayout()` can animate them with the rest of the page.
 */
export const liveLayouts = new Set<PoseLayout>()
