import { expect, test } from "@playwright/test"

test.describe("splitText", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto("text/split-text.html")
        await page.waitForFunction(() => (window as any).ready)
    })

    test("splits lines where the browser broke them", async ({ page }) => {
        const result = await page.evaluate(() => {
            const { lines, words } = (window as any).result
            const original = document.getElementById("original")!
            original.style.width = "200px"
            const range = document.createRange()
            range.selectNodeContents(original)
            const tops = new Set(
                Array.from(range.getClientRects()).map((r) => Math.round(r.top))
            )
            return {
                lines: lines.length,
                expected: tops.size,
                words: words.length,
                text: lines
                    .map((line: HTMLElement) => line.textContent)
                    .join(" "),
            }
        })

        expect(result.lines).toBeGreaterThan(1)
        expect(result.lines).toBe(result.expected)
        expect(result.words).toBe(13)
        expect(result.text.replace(/\s+/g, " ").trim()).toBe(
            "The quick brown fox jumps over the lazy dog and keeps on running"
        )
    })

    test("masked lines clip their content", async ({ page }) => {
        const clipped = await page.evaluate(() => {
            const { lines } = (window as any).result
            return lines.map((line: HTMLElement) => {
                const mask = line.parentElement!
                return (
                    mask.className === "split-line-mask" &&
                    getComputedStyle(mask).overflow === "clip"
                )
            })
        })
        expect(clipped.every(Boolean)).toBe(true)
    })

    test("chars keep their place in the unsplit text", async ({ page }) => {
        const drift = await page.evaluate(() => {
            const original = document.getElementById("original")!
            original.style.width = "200px"
            const { words } = (window as any).result
            const range = document.createRange()
            const text = original.firstChild as Text
            const start = text.data.indexOf("dog")
            range.setStart(text, start)
            range.setEnd(text, start + 3)
            const expected = range.getBoundingClientRect()
            const dog = words.find((w: HTMLElement) => w.textContent === "dog")
            /**
             * Compare against the line start of each, as the masked
             * lines are animating vertically.
             */
            const line = dog.closest(".split-line-mask")!
            return Math.abs(
                dog.getBoundingClientRect().left -
                    line.getBoundingClientRect().left -
                    (expected.left - original.getBoundingClientRect().left)
            )
        })
        expect(drift).toBeLessThan(1)
    })

    test("splits again when the width changes", async ({ page }) => {
        const before = await page.evaluate(
            () => (window as any).result.lines.length
        )
        await page.evaluate(() => {
            document.getElementById("lines")!.style.width = "600px"
        })
        await page.waitForFunction(() => (window as any).splits === 2)
        const after = await page.evaluate(
            () => (window as any).result.lines.length
        )
        expect(after).toBeLessThan(before)
    })

    test("revert puts back the original text", async ({ page }) => {
        const html = await page.evaluate(() => {
            ;(window as any).result.revert()
            return document.getElementById("lines")!.innerHTML.trim()
        })
        expect(html).toBe(
            "The quick brown fox jumps over the lazy dog and keeps on running"
        )
    })
})
