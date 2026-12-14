describe("LazyMotion strict mode", () => {
    it("throws for motion components in a Vite development build", () => {
        // React 18 also reports caught render errors to the window.
        cy.on("uncaught:exception", (error) => {
            if (error.message.includes("lazy-strict-mode")) return false
        })
        cy.visit("?test=lazy-strict")
        cy.get("#error").should("contain", "lazy-strict-mode")
    })
})
