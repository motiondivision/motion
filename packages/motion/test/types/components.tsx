/**
 * Props of the other components: unknown props are errors and handlers
 * are inferred. Compiles against Motion 15's types too.
 */
import * as React from "react"
import {
    Reorder,
    MotionConfig,
    AnimatePresence,
    LazyMotion,
    domAnimation,
    LayoutGroup,
    motion,
} from "motion/react"
export const A = () => (
    <>
        {/* @ts-expect-error */}
        <Reorder.Group values={[1]} onReorder={() => {}} notAProp />
        {/* @ts-expect-error */}
        <Reorder.Item value={1} notAProp />
        {/* @ts-expect-error */}
        <MotionConfig notAProp />
        {/* @ts-expect-error */}
        <AnimatePresence notAProp />
        {/* @ts-expect-error */}
        <LazyMotion features={domAnimation} notAProp />
        {/* @ts-expect-error */}
        <LayoutGroup notAProp />
        <Reorder.Item
            value={1}
            as="div"
            whileDrag={{ scale: 1 }}
            onDragEnd={(e, info) => info.point.x}
        />
        <Reorder.Group as="ol" axis="x" values={[1]} onReorder={(v) => v} />
    </>
)
