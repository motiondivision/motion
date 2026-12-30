import { expect, test } from "@playwright/test"

test("view: a pair keeps an author name on a new element another subject also matches", async ({
    page,
}) => {
    await page.goto("view/view-pair-names.html")
    const name = await page.evaluate(async () => {
        const { animateView } = (window as any).MotionDOM
        const box = document.getElementById("box")!
        box.className = "item old"
        box.style.viewTransitionName = "shared"
        const group = await animateView(
            () => {
                box.outerHTML =
                    '<div class="item new" style="view-transition-name:shared;width:160px;height:80px"></div>'
            },
            { duration: 0.1 }
        )
            .add(".item")
            .add(".old", ".new")
        await group.finished
        for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
        return (
            document.getElementById("container")!.firstChild as HTMLElement
        ).style.viewTransitionName
    })
    expect(name).toBe("shared")
})
