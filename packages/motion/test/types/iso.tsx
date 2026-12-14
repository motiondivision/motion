import * as React from "react"
import { motion, animate, useMotionValue } from "motion/react"
export const A = () => <motion.div onTap={(e, info) => info.point.x} />
export const B = () => <motion.div onAnimationComplete={(def) => {}} />
export const C2 = () => <motion.div onPan={(e, info) => info.delta.x} onHoverStart={(e) => e.clientX} />
export const D = () => <motion.div onUpdate={(latest) => latest} />
export const E = () => <motion.div drag onDragEnd={(e, info) => info.velocity.x} />
animate(0, 100, { onUpdate: (v) => v.toFixed() })
animate(0, 100, { ease: "easeOut", onUpdate: (v) => v.toFixed() })
const mv = useMotionValue(0)
animate(mv, 100, { onUpdate: (v) => v.toFixed() })
animate("div", { x: 1 }, { onUpdate: (v) => v })
