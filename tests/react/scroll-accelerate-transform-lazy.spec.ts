import { expect, test } from "@playwright/test"

/**
 * The first scroll-linked transform is written from JS while what plays it
 * on a native scroll timeline is fetched, then hands over to the timeline
 * without showing a wrong position.
 */
test("the first scroll-linked transform hands over to the timeline", async ({
    page,
}) => {
    await page.setViewportSize({ width: 800, height: 600 })
    await page.goto("?test=scroll-accelerate-transform-lazy")
    await page.waitForTimeout(300)

    const maxScroll = await page.evaluate(
        () => document.documentElement.scrollHeight - innerHeight
    )
    await page.evaluate((top) => window.scrollTo(0, top), maxScroll / 2)
    await page.waitForTimeout(100)

    /**
     * Read where the box is drawn on every frame from its first.
     */
    const samples: number[] = await page.evaluate(
        () =>
            new Promise<number[]>((resolve) => {
                const samples: number[] = []
                ;(window as any).show()
                const sample = () => {
                    const box = document.getElementById("box")
                    if (box) {
                        samples.push(
                            new DOMMatrix(getComputedStyle(box).transform).f
                        )
                    }
                    samples.length < 60
                        ? requestAnimationFrame(sample)
                        : resolve(samples)
                }
                requestAnimationFrame(sample)
            })
    )

    /**
     * useScroll measures the page in the frame the box mounts, so its
     * first frame is at 0, as it was before the fetch.
     */
    expect(samples.length).toBe(60)
    for (const y of samples.slice(1)) expect(y).toBeCloseTo(100, 0)

    const timelines = await page
        .locator("#box")
        .evaluate((el) =>
            el.getAnimations().map((a: any) => a.timeline?.constructor.name)
        )
    expect(timelines).toEqual(["ScrollTimeline"])

    /**
     * And it follows the next scroll.
     */
    await page.evaluate((top) => window.scrollTo(0, top), maxScroll / 4)
    await page.waitForTimeout(200)
    const y = await page
        .locator("#box")
        .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).f)
    expect(y).toBeCloseTo(50, 0)
})
