describe("Shared layout exit with a re-render", () => {
    it("doesn't throw when the closing element re-renders mid-animation", () => {
        const errors: string[] = []
        cy.on("uncaught:exception", (error) => {
            errors.push(error.stack || error.message)
            return false
        })

        cy.visit("?test=layout-shared-exit-rerender")
            .wait(200)
            .get("#card")
            .click()
            .wait(1500)
            .get("#renders")
            .should("have.text", "1")
            .then(() => {
                expect(errors.join("\n")).to.equal("")
            })
    })
})
