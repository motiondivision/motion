import { expect, test } from "@playwright/test"

/**
 * animateLayout() inside spaces that poses describe, in
 * dev/html/public/playwright/pose/space.html. Corners are read from
 * probes, as the Layout 3D tests do.
 */

type Quad = number[]

async function run(page: any, name: string, arg?: unknown) {
    await page.goto("pose/space.html")
    await page.waitForFunction(() => (window as any).ready)
    return page.evaluate(
        ([n, a]: [string, unknown]) => (window as any).cases[n](a),
        [name, arg]
    )
}

function expectCorners(shown: Quad, expected: Quad, label: string, by = 1) {
    shown.forEach((v, i) => {
        expect(
            Math.abs(v - expected[i]),
            `${label}: corner value ${i} ${v} vs ${expected[i]}`
        ).toBeLessThan(by)
    })
}

/**
 * A turned rectangle between two others: centre, size and turn each mix
 * linearly.
 */
function describe(q: Quad) {
    const [x0, y0, x1, y1, x2, y2, x3, y3] = q
    return {
        cx: (x0 + x2) / 2,
        cy: (y0 + y2) / 2,
        width: Math.hypot(x1 - x0, y1 - y0),
        height: Math.hypot(x3 - x0, y3 - y0),
        rotate: Math.atan2(y1 - y0, x1 - x0),
    }
}

function mixRects(a: Quad, b: Quad, p: number): Quad {
    const A = describe(a)
    const B = describe(b)
    const m = (k: "cx" | "cy" | "width" | "height" | "rotate") =>
        A[k] + (B[k] - A[k]) * p
    const [cx, cy, w, h, r] = [m("cx"), m("cy"), m("width"), m("height"), m("rotate")]
    return [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
    ].flatMap(([x, y]) => [
        cx + x * w * Math.cos(r) - y * h * Math.sin(r),
        cy + x * w * Math.sin(r) + y * h * Math.cos(r),
    ])
}

test.describe("animateLayout() in posed space", () => {
    test("moves a box within a posed plane in perspective", async ({ page }) => {
        const { expected, shown } = await run(page, "plane")
        shown.forEach((q: Quad, i: number) =>
            expectCorners(q, expected[i], ["0%", "50%", "100%"][i])
        )
    })

    test("moves a box while its posed container turns", async ({ page }) => {
        const { start, end, shown } = await run(page, "turns")
        ;[0, 0.5, 1].forEach((p, i) =>
            expectCorners(shown[i], mixRects(start, end, p), `${p * 100}%`)
        )
    })

    test("moves a box inside poses inside poses", async ({ page }) => {
        const { expected, shown } = await run(page, "nested")
        shown.forEach((q: Quad, i: number) =>
            expectCorners(q, expected[i], ["0%", "50%", "100%"][i])
        )
    })

    test("opens a flat element from a box on a posed plane, and back", async ({
        page,
    }) => {
        const r = await run(page, "shared")
        expectCorners(r.opening[0][0], r.box, "opens from the box")
        expectCorners(r.opened, r.modal, "opened")
        expectCorners(r.closing[0], r.modal, "closes from the modal")
        expectCorners(r.closing[1], r.box, "closed")
        // Shown at the box's size, with about the box's 10px corners
        // (foreshortened by the plane's tilt).
        const [rx, ry] = r.radius.split(" ").map(parseFloat)
        expect(Math.abs(rx * (120 / 300) - 10)).toBeLessThan(1)
        expect(Math.abs(ry * (90 / 200) - 10)).toBeLessThan(1)
    })

    test("a crossfading box follows the element it opens into", async ({
        page,
    }) => {
        const r = await run(page, "shared", true)
        const [modal, box] = r.opening[1]
        expectCorners(box, modal, "follower covers the lead")
        expect(+r.opacity[0]).toBeCloseTo(0.5, 1)
        expect(+r.opacity[1]).toBeCloseTo(0.5, 1)
    })

    test("composes the box's own transform on top", async ({ page }) => {
        const { expected, shown } = await run(page, "own")
        expectCorners(shown, expected, "50%, shifted 50px along the plane")
    })
})
