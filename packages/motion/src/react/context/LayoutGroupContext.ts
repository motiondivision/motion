import { createContext } from "react"

/**
 * The members of a `LayoutGroup`. Layout nodes add themselves;
 * `dirty(flush)` tells every member, once per layout flush, that the
 * layout of the group may change, by calling its `willUpdate()`.
 */
export interface NodeGroup {
    add(node: any): void
    remove(node: any): void
    dirty(flush: number): void
}

export interface LayoutGroupContextProps {
    id?: string
    group?: NodeGroup
    forceRender?: VoidFunction
}

export const LayoutGroupContext =
    /* @__PURE__ */ createContext<LayoutGroupContextProps>({})
