import { expect, test } from "@playwright/test"

/**
 * A layoutId pair crossing between two sliding pages is drawn in one
 * place, while the pages' x runs as an accelerated transform.
 */
test("a shared pair stays together while its parents slide", async ({
    page,
}) => {
    await page.goto("?test=layout-shared-accelerated-parent")
    await page.waitForTimeout(200)

    const worst = await page.evaluate(
        () =>
            new Promise<number>((resolve) => {
                let worst = 0
                let start: number | undefined
                const tick = (now: number) => {
                    start ??= now
                    const a = document.getElementById("a")
                    const b = document.getElementById("b")
                    if (a && b) {
                        const ra = a.getBoundingClientRect()
                        const rb = b.getBoundingClientRect()
                        worst = Math.max(worst, Math.abs(ra.left - rb.left))
                    }
                    now - start < 1400
                        ? requestAnimationFrame(tick)
                        : resolve(worst)
                }
                document.getElementById("go")!.click()
                requestAnimationFrame(tick)
            })
    )

    expect(worst).toBeLessThan(2)

    /**
     * The box has landed, so the sliding page is back on the compositor.
     */
    await page.waitForTimeout(400)
    const accelerated = await page.evaluate(
        () =>
            document.getElementById("b")!.parentElement!.getAnimations().length
    )
    expect(accelerated).toBe(1)
})
