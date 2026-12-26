describe("LazyMotion controls from motion/react-m", () => {
    it("starts and sets a subscribed element after the feature loads", () => {
        cy.visit("?test=lazy-motion-controls")
        cy.get("#start").should("be.enabled")
        cy.get("#box").should("have.css", "opacity", "0.25")
        cy.get("#start").click()
        cy.get("#box").should("have.css", "opacity", "1")
        cy.get("#reset").click()
        cy.get("#box").should("have.css", "opacity", "0.25")
    })
})
