import { drag } from "motion"
import {
    createElement,
    gesture,
    nextFrame,
    sleep,
    values,
} from "../../helpers/dom-drag-utils"

let stops: VoidFunction[] = []

afterEach(() => {
    stops.forEach((stop) => stop())
    stops = []
    document.body.innerHTML = ""
})

describe("drag release", () => {
    test("leaves a constraint edge it doesn't set to the transition", async () => {
        const element = createElement()
        stops.push(
            drag(element, {
                axis: "x",
                constraints: { right: 100 },
                elastic: false,
                momentum: false,
                transition: {
                    min: -20,
                    bounceStiffness: 300000,
                    bounceDamping: 1000000,
                },
            })
        )

        const pointer = await gesture(element).to(-1, 0)
        await pointer.to(-50, 0)
        pointer.end()
        await sleep(50)
        await nextFrame()

        expect(values(element).x).toBeCloseTo(-20)
    })
})
