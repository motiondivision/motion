import { scopeMotion } from "../../scope"
import { splitText } from "../split-text"

/**
 * JSDOM has no layout, so everything sits on one line. Line breaking is
 * covered by the Playwright tests.
 */
if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as any
}

function create(html: string) {
    const element = document.createElement("h1")
    element.innerHTML = html
    document.body.appendChild(element)
    return element
}

describe("splitText", () => {
    afterEach(() => {
        document.body.innerHTML = ""
    })

    test("splits into chars, words and lines", () => {
        const element = create("Hello world")
        const { chars, words, lines } = splitText(element)

        expect(chars.map((c) => c.textContent).join("")).toBe("Helloworld")
        expect(words.map((w) => w.textContent)).toEqual(["Hello", "world"])
        expect(lines.length).toBe(1)
        expect(chars[0].className).toBe("split-char")
        expect(words[1].dataset.index).toBe("1")
        expect(lines[0].className).toBe("split-line")
    })

    test("splits graphemes, not code units", () => {
        const element = create("é👍🏽")
        const { chars } = splitText(element)
        expect(chars.map((c) => c.textContent)).toEqual(["é", "👍🏽"])
    })

    test("keeps inline elements around words and chars", () => {
        const element = create('Go <a href="/x">to <em>the</em></a> page')
        const { words } = splitText(element)

        expect(words.map((w) => w.textContent)).toEqual([
            "Go",
            "to",
            "the",
            "page",
        ])
        const links = element.querySelectorAll("a")
        expect(links.length).toBe(1)
        expect(links[0].getAttribute("href")).toBe("/x")
        expect(links[0].querySelector("em")!.textContent).toBe("the")
    })

    test("revert puts back the original nodes", () => {
        const element = create("Hello <em>big</em> world")
        const nodes = Array.from(element.childNodes)
        const { revert } = splitText(element)

        expect(element.querySelector(".split-char")).not.toBeNull()
        revert()
        expect(Array.from(element.childNodes)).toEqual(nodes)
        nodes.forEach((node, i) => expect(element.childNodes[i]).toBe(node))
    })

    test("hides char-split words from screen readers and labels them", () => {
        const element = create("Hello world")
        const { words } = splitText(element)

        for (const word of words) {
            expect(word.getAttribute("aria-hidden")).toBe("true")
            const label = word.previousElementSibling as HTMLElement
            expect(label.dataset.splitLabel).toBe(word.textContent)
        }
        expect(element.getAttribute("aria-label")).toBeNull()
        expect(
            document.querySelectorAll("style[data-split-label]").length
        ).toBe(1)

        splitText(create("Again"))
        expect(
            document.querySelectorAll("style[data-split-label]").length
        ).toBe(1)
    })

    test("words not split into chars stay readable", () => {
        const element = create("Hello world")
        const { chars, words } = splitText(element, { preserveHyphens: true })

        expect(chars.length).toBe(0)
        expect(words[0].getAttribute("aria-hidden")).toBeNull()
    })

    test("mask wraps each line in a clipping block", () => {
        const element = create("Hello world")
        const { lines } = splitText(element, { mask: true })

        const mask = element.firstElementChild as HTMLElement
        expect(mask.className).toBe("split-line-mask")
        expect(mask.style.overflow).toBe("clip")
        expect(mask.style.display).toBe("block")
        expect(mask.firstElementChild).toBe(lines[0])
        expect(element.children.length).toBe(lines.length)
    })

    test("custom classes and splitBy", () => {
        const element = create("a,b")
        const { words, chars } = splitText(element, {
            splitBy: ",",
            charClass: "c",
            wordClass: "w",
            lineClass: "l",
        })

        expect(words.map((w) => w.className)).toEqual(["w", "w"])
        expect(chars.map((c) => c.className)).toContain("c-delimiter")
        expect(element.querySelector(".l")).not.toBeNull()
    })

    test("callback runs with the result and its cleanup runs on revert", () => {
        const element = create("Hello world")
        const cleanup = jest.fn()
        const onSplit = jest.fn(() => cleanup)

        const result = splitText(element, onSplit)
        expect(onSplit).toHaveBeenCalledTimes(1)
        expect(onSplit).toHaveBeenCalledWith(result)

        result.revert()
        expect(cleanup).toHaveBeenCalledTimes(1)
        expect(element.textContent).toBe("Hello world")
        expect(element.querySelector(".split-word")).toBeNull()
    })

    test("stopping an outer scope reverts a split with a callback", () => {
        const element = create("Hello world")
        const scope = scopeMotion(() => {
            splitText(element, () => {})
        })

        expect(element.querySelector(".split-word")).not.toBeNull()
        scope.stop()
        expect(element.querySelector(".split-word")).toBeNull()
        expect(element.textContent).toBe("Hello world")
    })

    test("accepts a selector", () => {
        create("Hi")
        expect(splitText("h1").chars.length).toBe(2)
    })
})
