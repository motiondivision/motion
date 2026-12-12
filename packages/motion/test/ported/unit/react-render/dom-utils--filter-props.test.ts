// Ported from packages/framer-motion/src/render/dom/utils/__tests__/filter-props.test.ts
import * as fs from "fs"
import * as path from "path"
import { filterProps } from "motion/react"
import type { MotionProps } from "motion/react"
import "../../helpers/jest-setup"

describe("filter-props", () => {
    it("forwards arbitrary non-Motion props by default", () => {
        const props = {
            id: "test",
            customAttribute: "value",
            animate: { opacity: 1 },
        } as MotionProps

        expect(filterProps(props, true, false)).toEqual({
            id: "test",
            customAttribute: "value",
        })
    })

    it("uses an injected validator for DOM props", () => {
        const onClick = () => {}
        const props = {
            id: "test",
            "data-foo": "bar",
            customAttribute: "value",
            animate: { opacity: 1 },
            onClick,
            onTap: () => {},
        } as MotionProps
        const isValidProp = (key: string) =>
            key === "id" || key === "data-foo"

        expect(filterProps(props, true, false, isValidProp)).toEqual({
            id: "test",
            "data-foo": "bar",
            onClick,
        })
    })
})
