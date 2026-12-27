import { expect, test, type Page } from "@playwright/test"

// Review cases for motiondivision/motion#4208, head 5dedc29.
// Run alongside tests/pose/shared.spec.ts, using the PR's own HTML fixture.
test.beforeEach(async ({ page }) => {
    await page.goto("pose/shared.html")
    await page.waitForFunction(() => !!(window as any).example)
})

// Replace the shared fixture for tests that want a single, flat card.
async function flat(page: Page) {
    await page.evaluate(() => {
        const w = window as any
        w.example.layout.stop()
        document.body.innerHTML = `
          <div id="pad" style="position:relative;width:720px;height:320px">
            <div id="tile" style="position:absolute;left:500px;top:80px;width:100px;height:100px">
              <button style="width:100%;height:100%">Open</button>
            </div>
          </div>`
        w.padElement = document.querySelector("#pad")
        w.tileElement = document.querySelector("#tile")
    })
}

async function hold(page: Page, sphere = false) {
    await flat(page)
    await page.evaluate((useSphere) => {
        const w = window as any
        const { pose, paginate, drag, sphere } = w.MotionPose
        const pages = paginate(1, { count: 4 })
        const shelf = {
            value: pages,
            at: (_i: number, p: number) => ({ x: (1 - p) * 100 }),
        }
        const globe = sphere({ count: 4, radius: 200 })
        w.tileElement.textContent = "Tile"
        const layout = pose([w.tileElement], useSphere ? globe : shelf)
        drag(layout, { momentum: false })
        w.heldTest = { layout, pages, shelf, globe }
    }, sphere)
    const rect = (await page.locator("#tile").boundingBox())!
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
    await page.mouse.down()
    await page.mouse.move(
        rect.x + rect.width / 2 - 60,
        rect.y + rect.height / 2
    )
}

test("a click without movement reaches a button on a draggable card", async ({
    page,
}) => {
    await flat(page)
    await page.evaluate(() => {
        const w = window as any
        const { pose, drag, motionValue } = w.MotionPose
        const l = pose([w.tileElement], {
            value: motionValue(0),
            at: (_i: number, p: number) => ({ x: p * 120 }),
        })
        drag(l)
        w.opened = false
        w.tileElement.querySelector("button").onclick = () => (w.opened = true)
    })
    await page.getByRole("button").click()
    expect(await page.evaluate(() => (window as any).opened)).toBe(true)
})

test("a hidden item releases its hit area", async ({ page }) => {
    await flat(page)
    const hit = await page.evaluate(() => {
        const {
            tileElement,
            MotionPose: { pose },
        } = window as any
        const { left, top } = tileElement.getBoundingClientRect()
        pose([tileElement], { at: () => null })
        return tileElement.contains(
            document.elementFromPoint(left + 50, top + 50)
        )
    })
    expect(hit).toBe(false)
})

test("an exiting card starts at the same position and scale", async ({
    page,
}) => {
    await flat(page)
    const [before, after] = await page.evaluate(() => {
        const {
            tileElement: el,
            MotionPose: { pose, animatePose },
        } = window as any
        const l = pose([el], { at: () => ({ x: 60 }) })
        const read = () => [
            el.getBoundingClientRect().left,
            el.getBoundingClientRect().width,
        ]
        const initial = read()
        animatePose(l, { at: () => null }, { duration: 4 })
        return [initial, read()]
    })
    expect(after).toEqual(before)
})

test("an instant animation can be disposed of synchronously", async ({
    page,
}) => {
    await flat(page)
    await page.evaluate(() => {
        const {
            tileElement,
            MotionPose: { pose, animatePose },
        } = window as any
        const l = pose([tileElement], { at: () => ({}) })
        animatePose(l, { at: () => ({ x: 120 }) }, { duration: 0 })
        l.stop()
    })
})

test("a stationary projected centre never writes infinity to the value", async ({
    page,
}) => {
    await flat(page)
    const result = await page.evaluate(() => {
        const {
            tileElement,
            padElement,
            MotionPose: { pose, wheel, motionValue },
        } = window as any
        const value = motionValue(0)
        const l = pose([tileElement], {
            value,
            at: (_i: number, p: number) => ({ rotateZ: p }),
        })
        wheel(l)
        padElement.dispatchEvent(
            new WheelEvent("wheel", {
                deltaX: 5,
                cancelable: true,
                bubbles: true,
            })
        )
        return value.get()
    })
    expect(Number.isFinite(result)).toBe(true)
})

test("stopping a pose releases drag styles when wheel was registered first", async ({
    page,
}) => {
    await flat(page)
    const styles = await page.evaluate(() => {
        const {
            tileElement,
            padElement,
            MotionPose: { pose, drag, wheel, motionValue },
        } = window as any
        const l = pose([tileElement], {
            value: motionValue(0),
            at: (_i: number, p: number) => ({ x: p * 120 }),
        })
        wheel(l)
        drag(l)
        l.stop()
        const { style } = padElement
        return ["touch-action", "user-select", "-webkit-user-select"].map(
            (key) => style.getPropertyValue(key)
        )
    })
    expect(styles).toEqual(["", "", ""])
})

test("the card directly opposite the front can turn to face us", async ({
    page,
}) => {
    const end = await page.evaluate(async () => {
        const { sphere, paginate } = (window as any).MotionPose
        const focus = paginate(0, { count: 12 })
        const globe = sphere({ count: 12, radius: 200, focus })
        focus.goTo(11)
        await new Promise((r) => setTimeout(r, 900))
        return globe.at(
            11,
            globe.value.map((v: any) => v.get())
        ).z
    })
    expect(end).toBeCloseTo(200, 1)
})

test("switching from sphere to shelf while pressed releases the old values", async ({
    page,
}) => {
    await hold(page, true)
    const held = () =>
        page.evaluate(
            () =>
                (window as any).heldTest.globe.value.filter(
                    (v: any) => v.holder
                ).length
        )
    expect(await held()).toBe(4)
    await page.evaluate(() => {
        const { layout, shelf } = (window as any).heldTest
        layout.set(shelf)
    })
    await page.mouse.up()
    expect(await held()).toBe(0)
})

test("a paginated shelf still settles when it loses its only subscriber", async ({
    page,
}) => {
    await hold(page)
    const read = () => page.evaluate(() => (window as any).heldTest.pages.get())
    expect(await read()).toBeCloseTo(1.6, 1)
    await page.evaluate(() => {
        ;(window as any).heldTest.layout.set({ at: () => ({}) })
    })
    await page.mouse.up()
    await expect.poll(read, { timeout: 2000 }).toBeCloseTo(2, 2)
})

test("an unrelated layout update leaves a pose animation on its own clock", async ({
    page,
}) => {
    await flat(page)
    const left = await page.evaluate(async () => {
        const {
            tileElement,
            MotionPose: { pose, animatePose, animateLayout },
        } = window as any
        const l = pose([tileElement], { at: () => ({}) })
        const start = tileElement.getBoundingClientRect().left
        animatePose(
            l,
            { at: () => ({ x: 200 }) },
            { duration: 8, ease: "linear" }
        )
        await new Promise((r) => setTimeout(r, 150))
        await animateLayout(
            () => {
                document.body.dataset.unrelated = "true"
            },
            { duration: 0.1 }
        )
        await new Promise((r) => setTimeout(r, 250))
        return tileElement.getBoundingClientRect().left - start
    })
    expect(left).toBeLessThan(100)
})

test("cancel releases the shared transform writer", async ({ page }) => {
    const after = await page.evaluate(async () => {
        const { example } = window as any
        const modal = document.getElementById("modal")!
        const a = await example.open(4)
        await new Promise((r) => setTimeout(r, 120))
        a.cancel()
        modal.style.transform = "none"
        for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
        return modal.style.transform
    })
    expect(after).toBe("none")
})

test("the retained face follows the card outside the clipped stage on close", async ({
    page,
}) => {
    const mismatch = await page.evaluate(async () => {
        const {
            example,
            MotionPose: { animateLayout },
        } = window as any
        document.getElementById("stage")!.style.overflow = "hidden"
        const a = await example.open(0.1)
        await a.finished
        const b = await animateLayout(
            () => {
                example.layout.elements[2].style.visibility = ""
            },
            { duration: 0.6, ease: "linear" }
        )
        await new Promise((r) => setTimeout(r, 180))
        const delta = Math.abs(example.modal().left - example.card().left)
        await b.finished
        document.getElementById("modal")!.hidden = true
        return delta
    })
    expect(mismatch).toBeLessThan(2)
})

test("reopening interrupts the retained face's close", async ({ page }) => {
    const left = await page.evaluate(async () => {
        const {
            example,
            MotionPose: { animateLayout },
        } = window as any
        document.getElementById("stage")!.style.overflow = "hidden"
        const a = await example.open(0.1)
        await a.finished
        await animateLayout(
            () => {
                example.layout.elements[2].style.visibility = ""
            },
            { duration: 1.5, ease: "linear" }
        )
        await new Promise((r) => setTimeout(r, 220))
        const d = await example.open(0.15)
        await d.finished
        await new Promise((r) => setTimeout(r, 80))
        return example.modal().left
    })
    expect(left).toBeCloseTo(820, 0)
})

test("a card restored from display none starts at the lightbox", async ({
    page,
}) => {
    const [before, after] = await page.evaluate(async () => {
        const {
            example,
            MotionPose: { animateLayout },
        } = window as any
        const card = example.layout.elements[2],
            modal = document.getElementById("modal")!
        card.hidden = true
        modal.hidden = false
        for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
        const start = example.modal()
        await animateLayout(
            () => {
                card.hidden = false
                modal.hidden = true
            },
            { duration: 4, ease: "linear" }
        )
        return [start, example.card()]
    })
    expect(Math.abs(after.left - before.left)).toBeLessThan(5)
    expect(Math.abs(after.top - before.top)).toBeLessThan(5)
})

test("reduced motion also applies when opening a shared photo", async ({
    page,
}) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.reload()
    await page.waitForFunction(() => !!(window as any).example)
    const left = await page.evaluate(async () => {
        const { example } = window as any
        await example.open(4)
        await new Promise((r) => setTimeout(r, 150))
        return example.modal().left
    })
    expect(left).toBeCloseTo(820, 0)
})

test("a shared transition can override the default duration", async ({
    page,
}) => {
    const left = await page.evaluate(async () => {
        const { example } = window as any
        await example.open(0.1).shared("photo", { duration: 4 })
        await new Promise((r) => setTimeout(r, 250))
        return example.modal().left
    })
    expect(left).toBeLessThan(780)
})

test("a resisted drag releases from the visible position", async ({ page }) => {
    await hold(page)
    const pad = (await page.locator("#pad").boundingBox())!
    await page.mouse.move(pad.x + 150, pad.y + 130, { steps: 4 })
    const start = await page.evaluate(() => {
        const w = window as any
        const { pages } = w.heldTest
        w.releaseSamples = []
        pages.on("change", (p: number) => w.releaseSamples.push(p))
        return pages.get()
    })
    expect(start).toBeCloseTo(3.7, 1)
    await page.mouse.up()
    await page.waitForFunction(() => (window as any).releaseSamples.length > 0)
    const first = await page.evaluate(() => (window as any).releaseSamples[0])
    expect(Math.abs(first - start)).toBeLessThan(0.2)
})

test("disposing the layout from a change handler does not crash pointermove", async ({
    page,
}) => {
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    await hold(page)
    await page.evaluate(() => {
        const { layout, pages } = (window as any).heldTest
        pages.on("change", () => layout.stop())
    })
    await page.mouse.move(430, 130)
    await page.mouse.up()
    await page.evaluate(() => new Promise(requestAnimationFrame))
    expect(errors).toEqual([])
})
