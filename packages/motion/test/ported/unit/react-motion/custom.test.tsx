// Ported from packages/framer-motion/src/motion/__tests__/custom.test.tsx
import "../../helpers/preload-features"
import * as React from "react"
import { ForwardedRef, SVGProps } from "react"
import { motion, useMotionValue } from "motion/react"
import type { MotionProps } from "motion/react"
import { nextFrame } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

interface Props {
    foo: boolean
}

function runTests(name: string, motionFactory: typeof motion.create) {
    describe(name, () => {
        test("accepts custom types", () => {
            const BaseComponent = React.forwardRef(
                (_props: Props, ref: ForwardedRef<HTMLDivElement>) => {
                    return <div ref={ref} />
                }
            )

            const MotionComponent = motionFactory(BaseComponent)

            const Component = () => <MotionComponent foo />

            render(<Component />)
        })

        test("accepts normal component", () => {
            const MotionComponent = motionFactory((props: Props) =>
                props.foo ? <div /> : null
            )

            const Component = () => <MotionComponent foo />

            render(<Component />)
        })

        test("doesn't forward motion props but does forward custom props", () => {
            let animate: any
            let foo: boolean = false
            const BaseComponent = React.forwardRef(
                (props: Props, ref: ForwardedRef<HTMLDivElement>) => {
                    animate = (props as any).animate
                    foo = props.foo
                    return <div ref={ref} />
                }
            )

            const MotionComponent = motionFactory(BaseComponent)

            const Component = () => <MotionComponent foo animate={{ x: 100 }} />

            render(<Component />)

            expect(animate).toBeUndefined()
            expect(foo).toBe(true)
        })

        test("forwards MotionProps if forwardMotionProps is defined", () => {
            let animate: any
            let foo: boolean = false
            const BaseComponent = React.forwardRef(
                (
                    props: React.PropsWithChildren<Props & MotionProps>,
                    ref: ForwardedRef<HTMLDivElement>
                ) => {
                    animate = props.animate
                    foo = props.foo
                    return <div ref={ref} />
                }
            )

            const MotionComponent = motionFactory(BaseComponent, {
                forwardMotionProps: true,
            })

            const Component = () => <MotionComponent foo animate={{ x: 100 }} />

            render(<Component />)

            expect(animate).toEqual({ x: 100 })
            expect(foo).toBe(true)
        })

        test("forwards MotionValue children as raw values", () => {
            let children: number
            const BaseComponent = React.forwardRef(
                (
                    props: React.PropsWithChildren<Props & MotionProps>,
                    ref: ForwardedRef<HTMLDivElement>
                ) => {
                    children = props.children as any
                    return <div ref={ref} />
                }
            )

            const MotionComponent = motionFactory(BaseComponent)

            const Component = () => (
                <MotionComponent foo>{useMotionValue(5)}</MotionComponent>
            )

            render(<Component />)

            expect(children!).toEqual(5)
        })

        test("Accepts children as a function if original component accepts children as a function", () => {
            const BaseComponent = React.forwardRef(
                (
                    props: Props & {
                        children:
                            | React.ReactNode
                            | (({
                                  isServer,
                              }: {
                                  isServer: boolean
                              }) => React.ReactNode)
                    },
                    ref: ForwardedRef<HTMLDivElement>
                ) => {
                    return (
                        <div ref={ref}>
                            {typeof props.children === "function"
                                ? props.children({ isServer: false })
                                : props.children}
                        </div>
                    )
                }
            )

            const MotionComponent = motionFactory(BaseComponent)

            const Component = () => (
                <MotionComponent foo>{() => <div />}</MotionComponent>
            )

            render(<Component />)
        })
    })
}

runTests("motion.create()", motion.create)

describe("motion.create() with type: 'svg'", () => {
    test("animates SVG-specific attributes like viewBox when type is 'svg'", async () => {
        // Custom SVG component that wraps an <svg> element
        const CustomSVG = React.forwardRef(
            (
                props: SVGProps<SVGSVGElement>,
                ref: ForwardedRef<SVGSVGElement>
            ) => {
                return <svg ref={ref} {...props} />
            }
        )

        // Without type: "svg", viewBox won't animate correctly
        // because motion treats custom components as HTML by default
        const MotionCustomSVG = motion.create(CustomSVG, { type: "svg" })

        const Component = () => {
            return (
                <MotionCustomSVG
                    data-testid="custom-svg"
                    viewBox="0 0 100 100"
                    transition={{ type: false }}
                    animate={{ viewBox: "100 100 200 200" }}
                />
            )
        }

        const { getByTestId } = render(<Component />)

        await nextFrame()

        expect(getByTestId("custom-svg")).toHaveAttribute(
            "viewBox",
            "100 100 200 200"
        )
    })
})
