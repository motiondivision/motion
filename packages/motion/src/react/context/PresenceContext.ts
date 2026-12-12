import { createContext } from "react"
import type { PresenceContextProps } from "../types"

/**
 * Provided by each child of `AnimatePresence` (through `PresenceChild`).
 * `null` outside `AnimatePresence`.
 */
export const PresenceContext =
    /* @__PURE__ */ createContext<PresenceContextProps | null>(null)
