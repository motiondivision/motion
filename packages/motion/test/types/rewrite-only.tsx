/**
 * Typed APIs the rewrite adds over Motion 15 (not in the Motion 15 check).
 */
import * as React from "react"
import * as client from "motion/react-client"

const Box = React.forwardRef<HTMLDivElement, { size: number }>((p, r) => (
    <div ref={r} style={{ width: p.size }} />
))
const ClientBox = client.create(Box)

export const Created = () => (
    <>
        <ClientBox size={1} animate={{ x: 1 }} />
        {/* @ts-expect-error size is a number */}
        <ClientBox size="1" />
    </>
)
