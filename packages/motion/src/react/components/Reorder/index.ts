import {
    createContext,
    createElement,
    forwardRef,
    useContext,
    useMemo,
    useState,
    type ReactElement,
    type ReactNode,
    type Ref,
} from "react"
import { invariant, warnOnce } from "../../../utils/errors"
import { isMotionValue, motionValue } from "../../../value/index"
import { transformValue } from "../../../value/transform-value"
import { LazyContext } from "../../context/LazyContext"
import { DragControls } from "../../gestures/drag-controls"
import { m } from "../../motion/m"
import type { HTMLElements, HTMLMotionProps } from "../../types"
import { useComposedRefs } from "../../utils/use-composed-refs"
import { useConstant } from "../../utils/use-constant"
import { useIsomorphicLayoutEffect } from "../../utils/use-isomorphic-effect"
import {
    applyStops,
    Axis,
    blurItem,
    BoardState,
    detectAxis,
    dragItem,
    endDrag,
    focusItem,
    joinGroup,
    GroupState,
    ItemState,
    keyDown,
    leaveGroup,
    measureConstraints,
    mountItem,
    pressItem,
    refocus,
    removeItem,
    startDrag,
    tabIndexOf,
    unmountItem,
} from "./state"
import { isSame } from "./utils"

export interface ReorderGroupProps<V> {
    /** The element to render, default `ul`. */
    as?: keyof HTMLElements
    /** The layout direction, detected from the items by default. */
    axis?: Axis
    /** The values the items represent, in order. */
    values: V[]
    /** Called with the new order, and the value that moved. */
    onReorder: (newOrder: V[], moved: V) => void
    children?: ReactNode
}

export interface ReorderItemProps<V> {
    /** The element to render, default `li`. */
    as?: keyof HTMLElements
    value: V
    children?: ReactNode
}

export interface ReorderBoardProps {
    /** Whether `value` may move from the group holding `from` to the one holding `to`. */
    canMove?: (value: any, from: any[], to: any[]) => boolean
    children?: ReactNode
}

/** The props of a Reorder component rendering `Tag`. */
type Props<P, Tag extends keyof HTMLElements> = Omit<P, "as"> & {
    as?: Tag
} & Omit<HTMLMotionProps<Tag>, keyof P | "ref"> & { ref?: Ref<any> }

export interface ReorderComponents {
    Group: <V, Tag extends keyof HTMLElements = "ul">(
        props: Props<ReorderGroupProps<V>, Tag>
    ) => ReactElement | null
    Item: <V, Tag extends keyof HTMLElements = "li">(
        props: Props<ReorderItemProps<V>, Tag>
    ) => ReactElement | null
    Board: (props: ReorderBoardProps) => ReactElement | null
}

/**
 * The group, in an object made again when its axis changes, so items
 * render again then.
 */
const GroupContext = /* @__PURE__ */ createContext<{ g: GroupState } | null>(
    null
)
const BoardContext = /* @__PURE__ */ createContext<BoardState | undefined>(
    undefined
)

/**
 * Groups whose items can be dragged, or moved with the keyboard, between
 * them.
 */
const Board = ({ canMove, children }: ReorderBoardProps) => {
    const board = useConstant<BoardState>(() => ({ groups: new Set() }))
    board.canMove = canMove
    return createElement(BoardContext.Provider, { value: board }, children)
}

const useSetter = <T>(set: (value: T) => void) => useConstant(() => set)

/**
 * `Reorder.Group`, `Reorder.Item` and `Reorder.Board`, rendering
 * components of `factory` (`motion`, or `m` for `LazyMotion`).
 */
export const createReorder = (factory: any): ReorderComponents => {
    /**
     * Inside a strict `LazyMotion`, `motion` components would throw: render
     * `m` components, which take their features from it.
     */
    const useComponent = (as: string) => {
        if (useContext(LazyContext).strict && factory !== m) {
            process.env.NODE_ENV !== "production" &&
                warnOnce(
                    false,
                    'You have rendered a `motion` component within a `LazyMotion` component. This will break tree shaking. For Reorder, import it from "motion/react-m"',
                    "lazy-strict-mode"
                )
            return (m as any)[as]
        }
        return factory[as]
    }

    const Group = forwardRef<any, any>(
        ({ as = "ul", axis, values, onReorder, ...props }, ref) => {
            process.env.NODE_ENV !== "production" &&
                invariant(
                    Boolean(values),
                    "Reorder.Group must be provided a values prop",
                    "reorder-values"
                )
            const board = useContext(BoardContext)
            const [detected, setDetected] = useState<Axis>("y")
            const g = useConstant<GroupState>(
                () => ({ items: new Set() } as any)
            )
            Object.assign(g, {
                values,
                onReorder,
                board,
                axis: axis || detected,
            })

            useIsomorphicLayoutEffect(() => {
                g.gone_ = false
                board?.groups.add(g)
                return () => {
                    // Before its items' cleanups, as it unmounts
                    g.gone_ = true
                    board?.groups.delete(g)
                }
            }, [board])

            useIsomorphicLayoutEffect(() => {
                /**
                 * An order sent to onReorder is pending until it commits,
                 * or until values change otherwise. Other commits keep it.
                 */
                if (
                    g.pending &&
                    (isSame(values, g.pending) || !isSame(values, g.from))
                ) {
                    g.pending = undefined
                }
                axis || setDetected(detectAxis(g))
                applyStops(g)
            })

            return createElement(
                GroupContext.Provider,
                // eslint-disable-next-line react-hooks/exhaustive-deps
                { value: useMemo(() => ({ g }), [g.axis]) },
                createElement(useComponent(as), {
                    ...props,
                    ref: useComposedRefs(
                        ref,
                        useSetter((el: HTMLElement | null) => (g.el = el))
                    ),
                    style: { ...props.style, overflowAnchor: "none" },
                })
            )
        }
    )

    const Item = forwardRef<any, any>(
        (
            {
                as = "li",
                value,
                style,
                layout = true,
                onPointerDown,
                onDragStart,
                onDrag,
                onDragEnd,
                onKeyDown,
                onFocus,
                onBlur,
                ...props
            },
            ref
        ) => {
            const { g } = useContext(GroupContext) || ({} as any)
            process.env.NODE_ENV !== "production" &&
                invariant(
                    Boolean(g),
                    "Reorder.Item must be a child of Reorder.Group",
                    "reorder-item-child"
                )
            const item = useConstant<ItemState>(
                () => ({ x: motionValue(0), y: motionValue(0) } as any)
            )
            const ownX = useConstant(() => item.x)
            const ownY = useConstant(() => item.y)
            item.x = isMotionValue(style?.x) ? style.x : ownX
            item.y = isMotionValue(style?.y) ? style.y : ownY
            const ownControls = useConstant(() => new DragControls())
            Object.assign(item, {
                value,
                g,
                props,
                controls: props.dragControls || ownControls,
            })
            const zIndex = useConstant(() =>
                transformValue(() =>
                    item.x.get() || item.y.get() ? 1 : "unset"
                )
            )

            useIsomorphicLayoutEffect(() => {
                item.mounted = true
                joinGroup(g, item)
                mountItem(item)
                return () => {
                    item.mounted = false
                    leaveGroup(g, item)
                    unmountItem(item)
                    queueMicrotask(() => item.mounted || removeItem(item))
                }
            }, [])

            useIsomorphicLayoutEffect(() => refocus(item))

            const { axis, board } = g
            const { dragConstraints } = props

            return createElement(useComponent(as), {
                drag: board || axis === "xy" ? true : axis,
                dragSnapToOrigin: true,
                layout,
                ...props,
                dragControls: item.controls,
                dragConstraints:
                    dragConstraints &&
                    ("current" in dragConstraints ||
                        dragConstraints.getBoundingClientRect)
                        ? () => measureConstraints(item, dragConstraints)
                        : dragConstraints,
                tabIndex: tabIndexOf(g, item),
                style: { ...style, x: item.x, y: item.y, zIndex },
                ref: useComposedRefs(
                    ref,
                    useSetter((el: HTMLElement | null) => (item.el = el))
                ),
                onPointerDown: (event: any) => {
                    pressItem(item, event)
                    onPointerDown?.(event)
                },
                onDragStart: (event: any, info: any) => {
                    if (item.adopted_) {
                        item.adopted_ = false
                    } else {
                        startDrag(item, event)
                        onDragStart?.(event, info)
                    }
                },
                onDrag: (event: any, info: any) => {
                    dragItem(item, info.velocity)
                    onDrag?.(event, info)
                },
                onDragEnd: (event: any, info: any) => {
                    endDrag(item)
                    onDragEnd?.(event, info)
                },
                onKeyDown: (event: any) => {
                    event.target === event.currentTarget &&
                        keyDown(item, event.key) &&
                        event.preventDefault()
                    onKeyDown?.(event)
                },
                onFocus: (event: any) => {
                    focusItem(item)
                    onFocus?.(event)
                },
                onBlur: (event: any) => {
                    blurItem(item)
                    onBlur?.(event)
                },
            })
        }
    )

    return { Group, Item, Board } as any
}
