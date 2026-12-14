import "../ported/helpers/preload-features"
import { act } from "@testing-library/react"
import { frame, motion } from "motion/react"
import { vi } from "vitest"
import {
    PointerEventFake,
    pointerDown,
    render,
} from "../ported/helpers/jest-setup"

describe("press, as in Motion 15", () => {
    test("a pointerup dispatched on window during a press cancels it", async () => {
        const onTap = vi.fn()
        const onTapCancel = vi.fn()
        const { container } = render(
            <motion.div onTap={onTap} onTapCancel={onTapCancel} />
        )
        pointerDown(container.firstChild as Element)
        act(() => {
            window.dispatchEvent(
                new PointerEventFake("pointerup", { isPrimary: true })
            )
        })
        await act(
            () => new Promise<void>((r) => frame.postRender(() => r()))
        )
        expect(onTap).not.toHaveBeenCalled()
        expect(onTapCancel).toHaveBeenCalledTimes(1)
    })
})
