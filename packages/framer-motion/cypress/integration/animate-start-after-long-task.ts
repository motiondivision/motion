/**
 * #4199: work that holds the main thread after animations start, before
 * the next paint, mustn't make the first frame start partway through.
 */
describe("Animations started before a long task", () => {
    it("start from their first frame, on WAAPI and the main thread", () => {
        cy.visit("?test=animate-start-after-long-task")
            .wait(200)
            .get("#toggle")
            .click()
            .wait(300)
            .get("#first-frame")
            .then(([$output]: any) => {
                const opacity = parseFloat($output.dataset.opacity)
                const height = parseFloat($output.dataset.height)
                expect(opacity).to.be.greaterThan(0.9)
                expect(height).to.be.greaterThan(90)
            })
    })
})
