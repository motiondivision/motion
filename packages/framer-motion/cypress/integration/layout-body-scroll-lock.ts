describe("Fixed body scroll lock", () => {
    it("keeps layout steady on lock and unlock and animates real movement", () => {
        cy.visit("?test=layout-body-scroll-lock")
        cy.get("#card")
        cy.scrollTo(0, 700)
        cy.get("#card").then(([card]) => {
            const { top, left } = card.getBoundingClientRect()
            const checkPosition = () => {
                const rect = card.getBoundingClientRect()
                expect(rect.top).to.be.closeTo(top, 1)
                expect(rect.left).to.be.closeTo(left, 1)
            }

            cy.get("#toggle").trigger("click")
            cy.window().its("scrollY").should("eq", 0)
            cy.nextFrame().nextFrame().then(checkPosition)
            cy.get("#toggle").trigger("click")
            cy.window().its("scrollY").should("eq", 700)
            cy.nextFrame().nextFrame().then(checkPosition)

            cy.get("#move")
                .trigger("click")
                .wait(200)
                .then(() => {
                    expect(card.getBoundingClientRect().top).to.be.within(
                        top + 1,
                        top + 99
                    )
                })
        })
    })
})
