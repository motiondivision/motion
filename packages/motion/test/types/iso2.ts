import type { ComponentProps } from "react"
import { motion, animate } from "motion/react"

type P = ComponentProps<typeof motion.div>
export const tap: P["onTap"] = (e, info) => info.point.x + e.timeStamp

type O = Parameters<typeof animate>
// @ts-expect-error animate has real parameter types (not unknown[])
export const x: 1 = null as any as O
