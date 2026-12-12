import { createContext } from "react"

/**
 * The members of a `LayoutGroup`. Layout nodes add themselves; `dirty()`
 * tells every member that the layout of the group may change, by calling
 * its `willUpdate()`.
 */
export interface NodeGroup {
    add(node: any): void
    remove(node: any): void
    dirty(): void
}

export interface LayoutGroupContextProps {
    id?: string
    group?: NodeGroup
    forceRender?: VoidFunction
}

export const LayoutGroupContext =
    /* @__PURE__ */ createContext<LayoutGroupContextProps>({})
