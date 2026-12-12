/**
 * Scaffold stub (WP12). Replace with the implementation; keep the export names.
 */
import { stub } from "../../utils/not-implemented"

export const motion: any = /* @__PURE__ */ new Proxy(
    { create: stub("motion.create") },
    { get: (t: any, key: string) => t[key] || stub("motion." + key) }
)
export const preloadFeatures: any = /* @__PURE__ */ stub("preloadFeatures")
