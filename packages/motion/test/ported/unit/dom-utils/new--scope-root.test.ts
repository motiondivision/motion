import { resolveElements, scopeMotion } from "motion"

afterEach(() => {
    document.body.innerHTML = ""
})

describe("resolveElements in a scopeMotion scope", () => {
    test("selectors resolve inside the root, explicit scopes win", () => {
        document.body.innerHTML = `<div class="a"><p></p></div><div class="b"><p></p></div>`
        const [a, b] = Array.from(document.querySelectorAll("div"))
        let found: Element[] = []
        let explicit: Element[] = []
        scopeMotion(b, () => {
            found = resolveElements("p")
            explicit = resolveElements("p", { current: a })
        })
        expect(found).toEqual([b.firstElementChild])
        expect(explicit).toEqual([a.firstElementChild])
        expect(resolveElements("p").length).toBe(2)
    })

    test("an inner root selector resolves inside the outer root", () => {
        document.body.innerHTML = `<div class="a"><p class="x"><i></i></p></div><div class="b"><p class="x"><i></i></p></div>`
        const b = document.querySelector(".b")!
        let found: Element[] = []
        scopeMotion(".b", () => {
            scopeMotion(".x", () => {
                found = resolveElements("i")
            })
        })
        expect(found).toEqual([b.querySelector("i")])
    })
})
