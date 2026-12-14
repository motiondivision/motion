import { renderToString } from "react-dom/server"
import { motion, motionValue } from "motion/react"

/**
 * Server-rendered output, as Motion 15 renders it.
 */
describe("SSR formatting, as in Motion 15", () => {
    test("opacity from motion values and initial is clamped to 0-1", () => {
        expect(
            renderToString(<motion.div style={{ opacity: motionValue(50) }} />)
        ).toBe('<div style="opacity:1"></div>')
        expect(renderToString(<motion.div initial={{ opacity: 50 }} />)).toBe(
            '<div style="opacity:1"></div>'
        )
        expect(
            renderToString(
                <motion.svg>
                    <motion.rect
                        initial={{ fillOpacity: 2, strokeOpacity: 0.5 }}
                    />
                </motion.svg>
            )
        ).toBe('<svg><rect fill-opacity="1" stroke-opacity="0.5"></rect></svg>')
    })

    test("the default originZ is written as 0", () => {
        expect(renderToString(<motion.div style={{ originX: 0.2 }} />)).toBe(
            '<div style="transform-origin:20% 50% 0"></div>'
        )
    })

    test("SVG attributes get their default units", () => {
        expect(
            renderToString(
                <motion.svg>
                    <motion.text initial={{ attrX: 5, attrY: 6, x: 10 }} />
                </motion.svg>
            )
        ).toBe(
            '<svg><text x="5px" y="6px" style="transform:translateX(10px);transform-origin:50% 50%;transform-box:fill-box"></text></svg>'
        )
        expect(
            renderToString(
                <motion.svg>
                    <motion.rect x={5} initial={{ width: 10 }} />
                </motion.svg>
            )
        ).toBe('<svg><rect x="5" width="10px"></rect></svg>')
    })
})
