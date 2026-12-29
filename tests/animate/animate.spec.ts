import { expect, Locator, Page, test } from "@playwright/test"

async function eachBox(
    page: Page,
    callback: (box: Locator, index: number) => Promise<void>
) {
    const boxes = page.locator(".box")
    const count = await boxes.count()

    await callback(boxes.nth(0), 0)
    await callback(boxes.nth(1), 1)
    await callback(boxes.nth(2), 2)
    if (count === 4) {
        await callback(boxes.nth(3), 3)
    }
}

async function waitForAnimation(url: string, page: Page, customTimeout = 500) {
    await page.goto(url)
    await page.reload()
    await page.waitForTimeout(customTimeout)
}

test.describe("animate() methods", () => {
    test.use({ viewport: { width: 500, height: 500 } })

    test("play", async ({ page }) => {
        await waitForAnimation("animate/animate-play.html", page)
        await eachBox(page, async (box) => {
            const style = await box.getAttribute("style")
            expect(style).toContain("transform: translateX(100px)")
        })
    })

    test("play with repeat: reverse", async ({ page }) => {
        await waitForAnimation("animate/animate-repeat-play.html", page, 600)
        await eachBox(page, async (box) => {
            // Verify the box is at its original position
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBeCloseTo(0)
        })
    })

    test("play interrupt", async ({ page }) => {
        await waitForAnimation("animate/animate-interrupt.html", page, 600)

        await eachBox(page, async (box) => {
            const text = await box.innerText()
            expect(text).not.toBe("0")
        })
    })

    test("play interrupt custom ease", async ({ page }) => {
        await waitForAnimation(
            "animate/animate-interrupt-custom-ease.html",
            page,
            600
        )
        await eachBox(page, async (box) => {
            expect(box).toHaveText("25")
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBeCloseTo(0)
        })
    })

    test("play after finished", async ({ page }) => {
        await waitForAnimation("animate/animate-play-again.html", page)
        await eachBox(page, async (box) => {
            const text = await box.innerText()
            expect(text).not.toBe("error")
        })
    })

    test("play after finished and setting time", async ({ page }) => {
        await waitForAnimation("animate/animate-play-again-time.html", page)
        await eachBox(page, async (box) => {
            const text = await box.innerText()
            expect(text).not.toBe("error")
        })
    })

    test("play after finished and setting speed", async ({ page }) => {
        await waitForAnimation(
            "animate/animate-play-again-speed.html",
            page,
            600
        )
        await eachBox(page, async (box) => {
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).not.toBeCloseTo(0)
            const text = await box.innerText()
            expect(text).not.toBe("error")
        })
    })

    test("play after setting speed", async ({ page }) => {
        await waitForAnimation("animate/animate-play-negative-speed.html", page)
        await eachBox(page, async (box) => {
            const text = await box.innerText()
            expect(text).not.toBe("error")
        })
    })

    test("cancel()", async ({ page }) => {
        await waitForAnimation("animate/animate-cancel.html", page)
        await eachBox(page, async (box) => {
            // Verify the box is at its original position
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBeCloseTo(0)
            const text = await box.innerText()
            expect(text).not.toBe("finished")
        })
    })

    test("cancel() after finish is a no-op", async ({ page }) => {
        await waitForAnimation(
            "animate/animate-cancel-after-finish.html",
            page
        )
        await eachBox(page, async (box) => {
            const id = await box.getAttribute("id")
            // cancel() after finish should not revert — the final value is committed
            const boundingBox = await box.boundingBox()
            expect(
                boundingBox?.x,
                `${id} should remain at final position after cancel`
            ).toBeCloseTo(100)
        })
    })

    test("cancel() after finish removes a pseudo-element animation", async ({
        page,
    }) => {
        await waitForAnimation("animate/animate-cancel-after-finish.html", page)
        // Its final value can't be committed, so the animation holds it.
        const pseudo = page.locator("#pseudo")
        await expect(pseudo).toHaveAttribute("data-finished", "0.5")
        expect(
            await pseudo.evaluate(
                (element) => getComputedStyle(element, "::before").opacity
            )
        ).toBe("1")
    })

    test("time=0 reverts a finished animation", async ({ page }) => {
        await waitForAnimation(
            "animate/animate-revert-after-finish.html",
            page
        )
        await eachBox(page, async (box) => {
            const id = await box.getAttribute("id")
            const text = await box.innerText()
            const boundingBox = await box.boundingBox()
            expect(
                boundingBox?.x,
                `${id} (${text}) should be at x=0 after time=0`
            ).toBeCloseTo(0)
        })
    })

    test("cancel() interrupt after pause()", async ({ page }) => {
        await waitForAnimation(
            "animate/animate-async-cancel-after-pause.html",
            page
        )
        await eachBox(page, async (box) => {
            // Verify the box is at its middle position
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBeCloseTo(0)
        })
    })

    test("cancel() interrupt with pause()", async ({ page }) => {
        await waitForAnimation(
            "animate/animate-async-cancel-interrupt.html",
            page
        )
        await eachBox(page, async (box) => {
            // Verify the box is at its middle position
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBeCloseTo(50)
        })
    })

    test(".finished", async ({ page }) => {
        await waitForAnimation("animate/animate-finished.html", page)

        await eachBox(page, async (box) => {
            const text = await box.innerText()
            expect(text).toBe("finished")
        })
    })

    test("subsequent .finished calls should fire immediately", async ({
        page,
    }) => {
        await waitForAnimation("animate/animate-finished-later.html", page)

        await eachBox(page, async (box) => {
            const text = await box.innerText()
            expect(text).toBe("finished")
        })
    })

    test("subsequent .finished calls should not fire immediately after replay", async ({
        page,
    }) => {
        await waitForAnimation(
            "animate/animate-finished-after-replay.html",
            page
        )

        await eachBox(page, async (box) => {
            const text = await box.innerText()
            expect(text).not.toBe("finished")
        })
    })

    test(".then() backwards compatibility", async ({ page }) => {
        await waitForAnimation("animate/animate-then.html", page)
        await eachBox(page, async (box) => {
            const text = await box.innerText()
            expect(text).toBe("finished")
        })
    })

    test("subsequent .then() calls should work immediately", async ({
        page,
    }) => {
        await waitForAnimation("animate/animate-then-later.html", page)

        await eachBox(page, async (box) => {
            const text = await box.innerText()
            expect(text).toBe("finished")
        })
    })

    test(".pause()", async ({ page }) => {
        await waitForAnimation("animate/animate-pause.html", page)

        await eachBox(page, async (box) => {
            const text = await box.innerText()
            expect(text).toBe("paused")
        })
    })

    test(".pause() before keyframe resolution", async ({ page }) => {
        await waitForAnimation("animate/animate-async-pause.html", page)
        await eachBox(page, async (box) => {
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBeCloseTo(0)
            const text = await box.innerText()
            expect(text).toBe("paused")
        })
    })

    test(".pause() before keyframe resolution, after set time", async ({
        page,
    }) => {
        await waitForAnimation(
            "animate/animate-async-pause-after-time.html",
            page
        )
        await eachBox(page, async (box) => {
            const text = await box.innerText()
            expect(text).toBe("0.1")
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBeCloseTo(50, 1)
        })
    })

    test("hybrid engine", async ({ page }) => {
        await waitForAnimation("animate/animate-pause.html", page)
        await eachBox(page, async (box) => {
            const id = await box.getAttribute("id")

            if (id === "js") {
                // Check if the JS animation has applied a transform style that starts with translateX
                const hasTranslateX = await page.evaluate((boxId) => {
                    const element = document.getElementById(boxId)
                    if (!element) return false
                    const style = element.getAttribute("style") || ""
                    return style.includes("translateX")
                }, id)

                expect(hasTranslateX).toBeTruthy()
            } else if (id === "mini" || id === "waapi") {
                // For mini and waapi, check they have active WAAPI animations
                const hasAnimation = await page.evaluate((boxId) => {
                    const element = document.getElementById(boxId)
                    if (!element) return false
                    return element.getAnimations().length > 0
                }, id)

                expect(hasAnimation).toBeTruthy()
            }
        })
    })

    test("hybrid engine: sync", async ({ page }) => {
        await waitForAnimation("animate/animate-pause.html", page)

        let prevOffset: number | null = null
        let numCompared = 0
        await eachBox(page, async (box) => {
            const boundingBox = await box.boundingBox()

            if (prevOffset && boundingBox) {
                numCompared++
                expect(boundingBox.x / 1000).toBeCloseTo(prevOffset / 1000, 1)
            }

            if (boundingBox) {
                prevOffset = boundingBox?.x
            }
        })

        expect(numCompared).toBe(2)
    })

    test("async time alignment", async ({ page }) => {
        await waitForAnimation("animate/animate-async-time.html", page)

        let prevOffset: number | null = null
        let numCompared = 0
        await eachBox(page, async (box) => {
            const boundingBox = await box.boundingBox()

            if (prevOffset && boundingBox) {
                numCompared++
                expect(boundingBox.x).toBeCloseTo(prevOffset, 1)
            }

            if (boundingBox) {
                prevOffset = boundingBox?.x
            }
        })

        expect(numCompared).toBe(2)
    })

    test("async stop prevents animation", async ({ page }) => {
        await waitForAnimation("animate/animate-async-stop.html", page)
        await eachBox(page, async (box) => {
            // Verify the box is at its original position
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBeCloseTo(0)
        })
    })

    test("stop() halts animation midway", async ({ page }) => {
        await waitForAnimation("animate/animate-stop.html", page)
        await eachBox(page, async (box) => {
            // Verify the box is at its original position
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).not.toBe(100)
            // Ensure a style has been applied
            const style = await box.getAttribute("style")
            expect(style).toContain("transform: translateX")
            expect(await box.innerText()).not.toBe("finished")
        })

        const boxes = page.locator(".box")
        const jsBox = boxes.nth(1)
        const waapiBox = boxes.nth(2)
        const jsX = Math.round((await jsBox.boundingBox())?.x || 100)
        const waapiX = Math.round((await waapiBox.boundingBox())?.x || 50)

        expect(Math.abs(jsX - waapiX)).toBeLessThanOrEqual(2)
    })

    test("stop() prevents animation from restarting with play()", async ({
        page,
    }) => {
        await waitForAnimation("animate/animate-stop-restart.html", page)
        await eachBox(page, async (box) => {
            // Verify the box is at its original position
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).not.toBe(100)
            // Ensure a style has been applied
            const style = await box.getAttribute("style")
            expect(style).toContain("transform: translateX")
        })
    })

    test("complete() after cancel()", async ({ page }) => {
        await waitForAnimation("animate/animate-cancel-complete.html", page)
        await eachBox(page, async (box) => {
            // Verify the box is at its original position
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBeCloseTo(100)
        })
    })

    test("complete() finishes animation at its end state", async ({ page }) => {
        await waitForAnimation("animate/animate-complete.html", page)
        await eachBox(page, async (box) => {
            // Verify the box is at its original position
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBe(100)
            // Ensure a style has been applied
            const style = await box.getAttribute("style")
            expect(style).toContain("transform: translateX(100px)")
        })
    })

    test("complete() with repeat and reverseType ends on final keyframe", async ({
        page,
    }) => {
        await waitForAnimation("animate/animate-repeat-complete.html", page)
        await eachBox(page, async (box) => {
            // Verify the box is at its original position
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBe(0)
            // Ensure a style has been applied
            const style = await box.getAttribute("style")
            expect(style).toContain("transform: ")
        })
    })

    test("complete() with repeat and reverseType ends on final keyframe with mirror", async ({
        page,
    }) => {
        await waitForAnimation(
            "animate/animate-repeat-complete-mirror.html",
            page
        )
        await eachBox(page, async (box, i) => {
            if (i === 0) return // animateMini doesn't support mirror
            // Verify the box is at its original position
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBe(0)
            // Ensure a style has been applied
            const style = await box.getAttribute("style")
            expect(style).toContain("transform: ")
        })
    })

    test("scroll", async ({ page }) => {
        await waitForAnimation("animate/animate-scroll.html", page)

        // Scroll 250px
        await page.evaluate(() => {
            window.scrollTo(0, 250)
        })

        await eachBox(page, async (box) => {
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBeCloseTo(50)
        })
    })
})

test.describe("animate() properties", () => {
    test(".time", async ({ page }) => {
        await waitForAnimation("animate/animate-time.html", page)
        await eachBox(page, async (box) => {
            expect(box).toHaveText("paused")
            const boundingBox = await box.boundingBox()
            expect(Math.round(boundingBox!.x)).toBeCloseTo(25)
        })
    })

    test(".time with delay", async ({ page }) => {
        await waitForAnimation("animate/animate-time-delay.html", page)
        await eachBox(page, async (box) => {
            expect(box).toHaveText("paused")
            const boundingBox = await box.boundingBox()
            expect(Math.round(boundingBox!.x)).toBeCloseTo(0)
        })
    })

    test(".speed", async ({ page }) => {
        await waitForAnimation("animate/animate-speed.html", page)
        await eachBox(page, async (box) => {
            expect(box).toHaveText("0.1")
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).not.toBeCloseTo(100)
        })
    })

    test(".speed reversed", async ({ page }) => {
        await waitForAnimation("animate/animate-speed-reverse.html", page)
        await eachBox(page, async (box) => {
            expect(box).toHaveText("finished")
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBe(0)
        })
    })

    test(".duration", async ({ page }) => {
        await waitForAnimation("animate/animate-duration-calc.html", page)

        await eachBox(page, async (box) => {
            const text = await box.innerText()
            expect(text).toBe("0.85")
        })
    })

    test(".duration with delay", async ({ page }) => {
        await waitForAnimation("animate/animate-iteration-duration.html", page)
        await eachBox(page, async (box) => {
            const text = await box.innerText()
            expect(text).toBe("1")
        })
    })
})

test.describe("animate() options", () => {
    test("repeat", async ({ page }) => {
        await waitForAnimation("animate/animate-repeat.html", page)
        await eachBox(page, async (box) => {
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBeCloseTo(25)
        })
    })
    test("repeat reverse", async ({ page }) => {
        await waitForAnimation("animate/animate-repeat-reverse.html", page)
        await eachBox(page, async (box) => {
            const boundingBox = await box.boundingBox()
            expect(boundingBox?.x).toBeCloseTo(75)
        })
    })

    test("css vars", async ({ page }) => {
        await waitForAnimation("animate/animate-css-vars.html", page)
        await eachBox(page, async (box) => {
            const style = await box.getAttribute("style")
            expect(style).toContain("opacity: var(--opacity-end)")
        })
    })

    test("interpolates a spaced variable and percentage color fallback", async ({
        page,
    }) => {
        await page.goto("animate/animate-css-vars.html")
        await expect(page.locator("#fallback")).toHaveCSS(
            "color",
            "rgba(180, 0, 0, 0.5)"
        )
    })

    test("css vars on SVG elements are written to style", async ({ page }) => {
        await waitForAnimation("animate/animate-svg-css-vars.html", page, 1000)

        for (const id of ["single", "sequence"]) {
            const path = page.locator(`#${id}`)

            const { trimEnd, hasAttribute, dasharray } = await path.evaluate(
                (element) => ({
                    trimEnd: element.style.getPropertyValue("--trim-end"),
                    hasAttribute: element.hasAttribute("--trim-end"),
                    dasharray: getComputedStyle(element).strokeDasharray,
                })
            )

            expect(hasAttribute).toBe(false)
            expect(parseFloat(trimEnd)).toBeGreaterThan(0)
            expect(parseFloat(trimEnd)).toBeLessThan(1)

            // var() only reads inline style, so the trim is visible in the
            // computed stroke-dasharray only if the variable landed there
            expect(dasharray).not.toBe("0px, 1px")
        }
    })

    test("SVG path d is written as an attribute", async ({ page }) => {
        await waitForAnimation("animate/animate-svg-path-d.html", page, 1000)

        for (const id of ["single", "sequence", "css"]) {
            const path = page.locator(`#${id}`)

            const { d, styleD, width } = await path.evaluate((element) => ({
                d: element.getAttribute("d")!,
                styleD: element.style.getPropertyValue("d"),
                width: (element as SVGPathElement).getBBox().width,
            }))

            // The third point travels from (90, 90) to (10, 90)
            const x = parseFloat(d.split(/[ML Z]+/).filter(Boolean)[4])
            expect(styleD).toBe("")
            expect(d.startsWith("M")).toBe(true)
            expect(width).toBeGreaterThan(0)
            expect(x).toBeLessThan(90)
            expect(x).toBeGreaterThan(10)
        }
    })

    test("transition.mixer mixes values the default mixer can't", async ({
        page,
    }) => {
        await waitForAnimation("animate/animate-mixer.html", page, 1000)

        for (const id of ["single", "sequence"]) {
            const d = await page.locator(`#${id}`).getAttribute("d")

            // The square's last corner travels from (90, 90) to (10, 90)
            const x = parseFloat(d!.split(/[ML Z]+/).filter(Boolean)[6])
            expect(x).toBeLessThan(90)
            expect(x).toBeGreaterThan(10)
        }

        // A mixer can't run on WAAPI, so filter animates on the main thread
        const filter = await page.locator("#filter").evaluate((element) => ({
            animations: element.getAnimations().length,
            filter: getComputedStyle(element).filter,
        }))
        expect(filter.animations).toBe(0)
        expect(filter.filter).toBe("blur(5px)")

        // Numbers blend as usual, so opacity runs on WAAPI without the mixer
        const opacity = await page
            .locator("#opacity")
            .evaluate((element) => element.getAnimations().length)
        expect(opacity).toBe(1)
        expect(await page.evaluate(() => (window as any).opacityMixed)).toBe(
            false
        )

        // A mixer that declines a color only the browser can blend leaves it to WAAPI
        const oklch = await page.locator("#oklch").evaluate((element) => ({
            animations: element.getAnimations().length,
            color: getComputedStyle(element).backgroundColor,
        }))
        expect(oklch.animations).toBe(1)
        expect(oklch.color).not.toBe("oklch(0.7 0.1 200)")
    })

    test("spring velocity", async ({ page }) => {
        await waitForAnimation("animate/animate-spring-velocity.html", page)
        const box = page.locator(".box")
        const text = await box.innerText()
        expect(text).toBe("pass")
    })
})

test.describe("animate() onUpdate", () => {
    test("onUpdate fires for an accelerated value", async ({ page }) => {
        await waitForAnimation(
            "animate/animate-opacity-onupdate.html",
            page,
            300
        )

        // onUpdate needs the value every frame, which WAAPI can't provide,
        // so opacity runs in JS. Without onUpdate it stays accelerated.
        const updates = await page.evaluate(() => (window as any).updates)
        expect(updates.length).toBeGreaterThan(1)
        expect(updates[updates.length - 1]).toBeGreaterThan(0.5)
        expect(updates[updates.length - 1]).toBeLessThan(1)

        const waapiCount = (id: string) =>
            page.locator(id).evaluate((el) => el.getAnimations().length)
        expect(await waapiCount("#with-onupdate")).toBe(0)
        expect(await waapiCount("#without-onupdate")).toBe(1)
    })
})

test.describe("animate() backgroundColor", () => {
    test("backgroundColor runs as a JS animation, not WAAPI", async ({
        page,
    }) => {
        await waitForAnimation(
            "animate/animate-color-accelerated.html",
            page,
            500
        )

        const box = page.locator("#color")

        // backgroundColor isn't accelerated: WAAPI mixes colors in sRGB but
        // Motion's JS (including its interrupt sampling) mixes in linear
        // space, so an interrupted WAAPI color jumped. It runs on the
        // per-frame JS path instead.
        const animationCount = await box.evaluate(
            (el) => el.getAnimations().length
        )
        expect(animationCount).toBe(0)

        // Mid-animation (500ms into a 10s linear red -> blue tween) the colour
        // must be strictly between the endpoints: red fading down, blue rising.
        const { r, g, b } = await box.evaluate((el) => {
            const match = getComputedStyle(el)
                .backgroundColor.match(/\d+/g)!
                .map(Number)
            return { r: match[0], g: match[1], b: match[2] }
        })

        expect(r).toBeLessThan(255)
        expect(r).toBeGreaterThan(0)
        expect(b).toBeLessThan(255)
        expect(b).toBeGreaterThan(0)
        expect(g).toBe(0)
    })

    test("interrupting a color animation lands on the new target", async ({
        page,
    }) => {
        // Long enough for the 500ms interrupt + 300ms green animation to finish.
        await waitForAnimation(
            "animate/animate-color-interrupt.html",
            page,
            1500
        )

        const box = page.locator("#color")
        expect(await box.innerText()).toBe("finished")

        const { r, g, b } = await box.evaluate((el) => {
            const match = getComputedStyle(el)
                .backgroundColor.match(/\d+/g)!
                .map(Number)
            return { r: match[0], g: match[1], b: match[2] }
        })

        // Final colour should be the interrupt target green, not blue.
        expect(r).toBeCloseTo(0, 0)
        expect(g).toBeCloseTo(255, 0)
        expect(b).toBeCloseTo(0, 0)
    })
})

test.describe("NativeAnimation", () => {
    test("then", async ({ page }) => {
        await waitForAnimation("animate/animate-wrapper-then.html", page)
        const boxes = page.locator(".box")
        const box = boxes.first()
        const boundingBox = await box.boundingBox()
        expect(boundingBox?.x).toBeCloseTo(0)
        expect(await box.innerText()).toBe("finished")
    })

    test("finished", async ({ page }) => {
        await waitForAnimation("animate/animate-wrapper-finished.html", page)
        const boxes = page.locator(".box")
        const box = boxes.first()
        const boundingBox = await box.boundingBox()
        expect(boundingBox?.x).toBeCloseTo(0)
        expect(await box.innerText()).toBe("finished")
    })
})

