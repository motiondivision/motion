import { expect, Page, test } from "@playwright/test"

/**
 * Scroll-linked transforms play as WAAPI animations on a native
 * ScrollTimeline or ViewTimeline, as Motion 15's do, and show the same
 * transform as the main thread would. Those Motion 15 keeps on the main
 * thread (repeat, onUpdate) have no WAAPI animation.
 */

const frames = (page: Page) =>
    page.evaluate(
        () =>
            new Promise<void>((resolve) =>
                requestAnimationFrame(() =>
                    requestAnimationFrame(() =>
                        requestAnimationFrame(() => resolve())
                    )
                )
            )
    )

const read = (page: Page, id: string, expected: string) =>
    page.evaluate(
        ([id, expected]) => {
            const element = document.getElementById(id)!
            const shown = new DOMMatrix(getComputedStyle(element).transform)
            const target = new DOMMatrix(expected)
            const keys = ["a", "b", "c", "d", "e", "f"] as const
            return {
                timeline: element
                    .getAnimations()
                    .map(
                        (a) =>
                            Object.keys(a.effect!.getKeyframes()[0]).includes(
                                "transform"
                            ) && a.timeline?.constructor.name
                    )
                    .filter(Boolean)
                    .join(),
                error: Math.max(
                    ...keys.map((k) => Math.abs(shown[k] - target[k]))
                ),
                shown: shown.toString(),
            }
        },
        [id, expected]
    )

const pageCases: [string, string, string][] = [
    ["x", "translateX(250px)", "ScrollTimeline"],
    ["x-default", "translateX(250px)", "ScrollTimeline"],
    ["y", "translateY(250px)", "ScrollTimeline"],
    ["scale", "scale(1.5)", "ScrollTimeline"],
    ["rotate", "rotate(45deg)", "ScrollTimeline"],
    [
        "combined",
        "translateX(250px) scale(1.5) rotate(45deg)",
        "ScrollTimeline",
    ],
    ["x-opacity", "translateX(250px)", "ScrollTimeline"],
    // cubic-bezier(0.42, 0, 1, 1) at 0.5
    ["x-ease", "translateX(157.68px)", "ScrollTimeline"],
    ["x-keyframes", "translateX(500px)", "ScrollTimeline"],
    ["x-times", "translateX(350px)", "ScrollTimeline"],
    // 1s delay of 4s: 1s into a 3s tween
    ["x-delay", "translateX(166.667px)", "ScrollTimeline"],
    ["x-y-durations", "translate(250px, 50px)", "ScrollTimeline"],
    ["x-percent", "translateX(5px)", "ScrollTimeline"],
    ["x-repeat", "translateX(250px)", ""],
    ["x-update", "translateX(250px)", ""],
]

test.describe("scroll() with transforms", () => {
    test.use({ viewport: { width: 500, height: 500 } })

    test.beforeEach(async ({ page }) => {
        await page.goto("scroll/scroll-transform-timeline.html")
        await frames(page)
    })

    test("page scroll: transforms run on a native ScrollTimeline", async ({
        page,
    }) => {
        await page.evaluate(() => window.scrollTo(0, 1000))
        await frames(page)
        await page.waitForTimeout(100)

        for (const [id, transform, timeline] of pageCases) {
            const result = await read(page, id, transform)
            expect(result.timeline, id).toBe(timeline)
            expect(result.error, `${id}: ${result.shown}`).toBeLessThan(0.5)
        }
    })

    test("target: x runs on a native ViewTimeline", async ({ page }) => {
        // The target spans 700px (enters) to 1700px (leaves)
        await page.evaluate(() => window.scrollTo(0, 1200))
        await frames(page)
        await page.waitForTimeout(100)
        const result = await read(page, "view", "translateX(250px)")
        expect(result.timeline).toBe("ViewTimeline")
        expect(result.error, result.shown).toBeLessThan(0.5)
    })

    test("container and axis: x runs on a native ScrollTimeline", async ({
        page,
    }) => {
        await page.evaluate(() => {
            const container = document.getElementById("container")!
            container.scrollLeft =
                (container.scrollWidth - container.clientWidth) / 2
        })
        await frames(page)
        await page.waitForTimeout(100)
        const result = await read(page, "in-container", "translateX(250px)")
        expect(result.timeline).toBe("ScrollTimeline")
        expect(result.error, result.shown).toBeLessThan(0.5)
    })
})
