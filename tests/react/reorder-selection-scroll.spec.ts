import { expect, test } from "@playwright/test"

// WebKit's native selection scrolling needs a real mouse press on text.
test.use({ browserName: "webkit", launchOptions: {} })

test("dragging below a Reorder list doesn't scroll into expanding overflow", async ({
    page,
}) => {
    await page.goto("?test=reorder-selection-scroll")
    const item = page.getByText("Item 5")
    await expect(item).toBeVisible()
    const box = (await item.boundingBox())!
    const x = box.x + 19
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + 190, { steps: 20 })
    for (let i = 0; i < 32; i++) {
        await page.mouse.move(x, y + 190 + (i % 3))
        await page.waitForTimeout(30)
    }

    // A transformed item can extend the list. Continued native scrolling
    // feeds back into the drag offset and adds thousands of pixels.
    const height = await page
        .locator("#scroller")
        .evaluate((el) => el.scrollHeight)
    expect(height).toBeLessThan(1000)
    expect((await item.boundingBox())!.y).toBeGreaterThan(box.y + 100)
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
        ""
    )
    await page.mouse.up()
})
