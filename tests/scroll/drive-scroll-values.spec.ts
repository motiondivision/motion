import { expect, Page, test } from "@playwright/test"

async function settle(page: Page) {
    await page.evaluate(
        () =>
            new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(resolve))
            )
    )
}

const timelineOf = (page: Page, selector: string) =>
    page.evaluate((s) => {
        const [animation] = document.querySelector(s)!.getAnimations()
        return animation?.timeline?.constructor.name ?? "none"
    }, selector)

const opacityOf = (page: Page, selector: string) =>
    page.evaluate(
        (s) => parseFloat(getComputedStyle(document.querySelector(s)!).opacity),
        selector
    )

test.describe("drive(animation, scrollYProgress)", () => {
    test.use({ viewport: { width: 500, height: 500 } })

    test.beforeEach(async ({ page }) => {
        await page.goto("scroll/drive-scroll-values.html")
        await page.waitForFunction(() => (window as any).ready)
        await settle(page)
    })

    test("hands WAAPI animations to a native ScrollTimeline", async ({
        page,
    }) => {
        const supported = await page.evaluate(
            () => typeof (window as any).ScrollTimeline === "function"
        )
        test.skip(!supported, "No ScrollTimeline in this browser")

        expect(await timelineOf(page, "#opacity")).toBe("ScrollTimeline")
        expect(await timelineOf(page, "#transform")).toBe("ScrollTimeline")

        /**
         * Nothing subscribes to scrollYProgress, so it never listens to
         * scroll.
         */
        expect(
            await page.evaluate(() => (window as any).scrollListenersAfterDrive)
        ).toBe(0)
    })

    test("doesn't autoplay and follows scroll", async ({ page }) => {
        await page.waitForTimeout(300)
        expect(await opacityOf(page, "#opacity")).toBeCloseTo(0, 1)

        await page.evaluate(() => {
            const max =
                document.documentElement.scrollHeight - window.innerHeight
            window.scrollTo(0, max / 2)
        })
        await settle(page)
        await settle(page)

        expect(await opacityOf(page, "#opacity")).toBeCloseTo(0.5, 1)
        const x = await page.evaluate(
            () =>
                new DOMMatrix(
                    getComputedStyle(document.querySelector("#transform")!)
                        .transform
                ).m41
        )
        expect(x).toBeCloseTo(50, 0)
    })

    test("any other progress drives from the main thread", async ({
        page,
    }) => {
        expect(await timelineOf(page, "#plain")).not.toBe("ScrollTimeline")
        await page.waitForTimeout(300)
        expect(await opacityOf(page, "#plain")).toBeCloseTo(0, 1)

        await page.evaluate(() => (window as any).plainProgress.set(0.25))
        await settle(page)
        expect(await opacityOf(page, "#plain")).toBeCloseTo(0.25, 1)
    })
})
