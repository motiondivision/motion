/**
 * Review R2 L7: `isStatic` decides which hooks a motion component runs.
 * A context provider that toggles it must not change the hook order: the
 * value of the first render is kept.
 */
import "../../helpers/preload-features"
import { motion, MotionConfigContext } from "motion/react"
import { useContext } from "react"
import { render } from "../../helpers/jest-setup"

describe("isStatic toggled by a custom provider", () => {
    test("renders without a hook order error", () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {})
        const Component = ({ isStatic }: { isStatic: boolean }) => {
            const config = useContext(MotionConfigContext)
            return (
                <MotionConfigContext.Provider value={{ ...config, isStatic }}>
                    <motion.div data-testid="el" style={{ opacity: 0.5 }} />
                </MotionConfigContext.Provider>
            )
        }
        const { getByTestId, rerender } = render(<Component isStatic={false} />)
        expect(() => rerender(<Component isStatic />)).not.toThrow()
        expect(() => rerender(<Component isStatic={false} />)).not.toThrow()
        expect(getByTestId("el")).toHaveStyle("opacity: 0.5")
        expect(error).not.toHaveBeenCalled()
        error.mockRestore()
    })
})
