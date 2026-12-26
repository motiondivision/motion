import { motion, useScroll, useTransform } from "framer-motion"
import * as React from "react"

/**
 * The first scroll-linked transform on a page, mounted while the page is
 * already scrolled, so it's written from JS while what plays it on the
 * timeline is fetched, then moves there.
 */
export const App = () => {
    const [isShown, setIsShown] = React.useState(false)
    ;(window as any).show = () => setIsShown(true)

    return (
        <>
            <div style={{ height: "300vh" }} />
            {isShown && <Box />}
        </>
    )
}

const Box = () => {
    const { scrollYProgress } = useScroll()
    const y = useTransform(scrollYProgress, [0, 1], [0, 200])

    return (
        <motion.div
            id="box"
            style={{
                position: "fixed",
                top: 0,
                left: 0,
                width: 100,
                height: 100,
                background: "red",
                y,
            }}
        />
    )
}
