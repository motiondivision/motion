function expectNoTransform(id: string) {
    cy.get(`#${id}`).then(($el) => {
        const { transform } = getComputedStyle($el[0])
        expect(transform, `#${id} transform`).to.be.oneOf(["none", ""])
    })
}

describe("Nested layout children", () => {
    it("Don't keep a stale transform when an ancestor animation outlasts theirs", () => {
        cy.visit("?test=layout-nested-stale-child")
            .wait(200)
            .window()
            .then((win: any) => win.setHover(true))
            .wait(600)
            .get("#move")
            .trigger("click")
            .wait(150)
            .window()
            .then((win: any) => win.setHover(false))
            .wait(2500)

        expectNoTransform("art")
        expectNoTransform("badge")
    })
})
