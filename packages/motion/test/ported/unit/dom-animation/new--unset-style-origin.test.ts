import { animate } from "motion"

/**
 * An unset style reads as 0 from the DOM. It animates like "none": in the
 * form of the other keyframes (a colour), or to 0 when they are "none".
 */
describe("unset style origin", () => {
    test("a colour animates from an unset background colour", async () => {
        const div = document.createElement("div")
        document.body.appendChild(div)
        const seen: any[] = []
        await animate(
            div,
            { backgroundColor: "#000" },
            { duration: 0.05, onUpdate: (v: any) => seen.push(v) }
        )
        expect(seen.length).toBeGreaterThan(0)
        for (const v of seen) expect(typeof v).toBe("string")
        expect(div.style.backgroundColor).toBe("rgb(0, 0, 0)")
    })

    test("x animates to none as 0", async () => {
        const div = document.createElement("div")
        document.body.appendChild(div)
        const seen: any[] = []
        await animate(
            div,
            { x: "none" },
            { duration: 0.05, onUpdate: (v: any) => seen.push(v) }
        )
        // Every frame shows 0; the end shows the target as given.
        for (const v of seen.slice(0, -1)) expect(v).toBe(0)
        expect(div.style.transform).toBe("none")
    })
})
