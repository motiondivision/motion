import { act, useId, useMemo } from "react"
import { PresenceContext } from "../../components/AnimatePresence/context"
import { render } from "../../jest.setup"
import { motion } from "../../render/components/motion-async/proxy"

const settle = async (ms = 0) => {
    for (let i = 0; i < 5; i++) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, ms))
        })
    }
}

/**
 * This file doesn't import AnimatePresence, as an app with its own
 * presence component might not.
 */
describe("a component that provides PresenceContext itself", () => {
    test("gets exit animations from motion components that fetch features", async () => {
        const onExitComplete = jest.fn()
        const register = jest.fn(() => () => {})

        const Presence = ({ isPresent }: { isPresent: boolean }) => {
            const id = useId()
            const context = useMemo(
                () => ({
                    id,
                    isPresent,
                    onExitComplete,
                    register,
                }),
                [isPresent]
            )

            return (
                <PresenceContext.Provider value={context}>
                    <motion.div
                        id="exits"
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.05 }}
                    />
                </PresenceContext.Provider>
            )
        }

        const { container, rerender } = render(<Presence isPresent />)
        await settle()

        expect(register).toHaveBeenCalled()

        rerender(<Presence isPresent={false} />)
        await settle(40)

        const element = container.querySelector("#exits") as HTMLElement
        expect(element.style.opacity).toBe("0")
        expect(onExitComplete).toHaveBeenCalledTimes(1)
    })
})
