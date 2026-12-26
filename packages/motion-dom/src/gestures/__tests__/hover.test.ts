import { hover } from "../hover"

function setup() {
    const element = document.createElement("div")
    document.body.appendChild(element)
    const events: string[] = []
    const cancel = hover(element, () => {
        events.push("start")
        return ({ type }) => events.push(type)
    })
    const fire = (type: string, target: EventTarget = element) =>
        target.dispatchEvent(new Event(type))

    return { events, cancel, fire }
}

describe("hover", () => {
    test.each(["pointerup", "pointercancel"])(
        "leaving during a press ends the hover on %s",
        (endEvent) => {
            const { events, fire } = setup()

            fire("pointerenter")
            fire("pointerdown")
            fire("pointerdown")
            fire("pointerleave")
            expect(events).toEqual(["start"])

            fire(endEvent, window)
            expect(events).toEqual(["start", endEvent])

            fire("pointerup", window)
            fire("pointercancel", window)
            expect(events).toEqual(["start", endEvent])
        }
    )

    test("cancelling during a press removes every listener", () => {
        const { events, cancel, fire } = setup()

        fire("pointerenter")
        fire("pointerdown")
        fire("pointerleave")
        cancel()
        fire("pointerup", window)
        fire("pointerenter")

        expect(events).toEqual(["start"])
    })
})
