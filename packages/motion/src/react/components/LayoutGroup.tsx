import { ReactNode, useContext, useMemo, useReducer, useRef } from "react"
import {
    LayoutGroupContext,
    LayoutGroupContextProps,
    NodeGroup,
} from "../context/LayoutGroupContext"

interface Props {
    id?: string
    inherit?: boolean | "id"
    children?: ReactNode
}

const createNodeGroup = (): NodeGroup => {
    const nodes = new Set<any>()
    let dirtyAt: number
    return {
        add: (node) => nodes.add(node),
        remove: (node) => nodes.delete(node),
        // Once per flush: every member is queued for all of it
        dirty: (flush) => {
            if (dirtyAt !== flush) {
                dirtyAt = flush
                nodes.forEach((node) => node.willUpdate?.())
            }
        },
    }
}

/**
 * Groups components that affect each other's layout without rendering
 * together. `id` namespaces the `layoutId`s inside: nested groups join
 * their ids with "-". `inherit` (default true): `"id"` inherits only the
 * id, `false` neither the id nor the group.
 */
export const LayoutGroup = ({ children, id, inherit = true }: Props) => {
    const parent = useContext(LayoutGroupContext)
    const [renderKey, forceRender] = useReducer((n: number) => n + 1, 0)
    const base = useRef<LayoutGroupContextProps | null>(null)

    if (!base.current) {
        const parentId = inherit && parent.id
        base.current = {
            id: parentId ? (id ? parentId + "-" + id : parentId) : id,
            group: (inherit === true && parent.group) || createNodeGroup(),
        }
    }

    const context = useMemo(
        () => ({ ...base.current, forceRender }),
        [renderKey]
    )

    return (
        <LayoutGroupContext.Provider value={context}>
            {children}
        </LayoutGroupContext.Provider>
    )
}
