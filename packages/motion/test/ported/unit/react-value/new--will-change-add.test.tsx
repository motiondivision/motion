import "../../helpers/preload-features"
import { motion, motionValue, useAnimate } from "motion/react"
import { useEffect } from "react"
import { nextFrame } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

const createWillChange = () => {
    const willChange: any = motionValue("auto")
    willChange.add = vi.fn()
    return willChange
}

describe("a willChange value with add()", () => {
    test("hears of each value an animation starts", async () => {
        const willChange = createWillChange()
        render(
            <motion.div
                animate={{ x: 100, opacity: 0.5 }}
                transition={{ duration: 0.1 }}
                style={{ willChange }}
            />
        )
        await nextFrame()
        expect(willChange.add).toHaveBeenCalledWith("x")
        expect(willChange.add).toHaveBeenCalledWith("opacity")
    })

    test("hears of values animate() starts on the element", async () => {
        const willChange = createWillChange()
        const Component = () => {
            const [scope, animate] = useAnimate()
            useEffect(() => {
                animate(scope.current, { scale: 2 }, { duration: 0.1 })
            }, [])
            return <motion.div ref={scope} style={{ willChange }} />
        }
        render(<Component />)
        await nextFrame()
        expect(willChange.add).toHaveBeenCalledWith("scale")
    })
})
