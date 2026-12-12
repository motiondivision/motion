// Ported from packages/framer-motion/src/components/Reorder/__tests__/index.test.tsx
import "../../helpers/preload-features"
import { act } from "react"
import { useContext, useLayoutEffect, useRef, useState } from "react"
import { fireEvent } from "@testing-library/react"
import { Reorder } from "motion/react"
import { render } from "../../helpers/jest-setup"

describe("Reorder", () => {

    it("Calls the cleanup a callback ref returns, rather than the ref with null", () => {
        const calls: Array<string | null> = []
        const callbackRef = (name: string) => (element: Element | null) => {
            calls.push(element ? name : null)
            return () => {
                calls.push(`${name} cleanup`)
            }
        }

        const { unmount } = render(
            <Reorder.Group
                ref={callbackRef("group")}
                onReorder={() => {}}
                values={[0]}
            >
                <Reorder.Item ref={callbackRef("item")} value={0} />
            </Reorder.Group>
        )
        unmount()

        expect([...calls].sort()).toEqual([
            "group",
            "group cleanup",
            "item",
            "item cleanup",
        ])
    })
})
