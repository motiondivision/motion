describe("Shared layout crossfade with a relayout mid-flight", () => {
    it("keeps crossfading when the target's layout changes", () => {
        cy.visit("?test=layout-shared-crossfade-relayout")
            .wait(200)
            .get("#go")
            .click()
            .wait(3200)
            .get("#out")
            .should(($out) => {
                const [held, exit, cover] = $out.text().split(" ").map(Number)
                // The opacity changes every frame. A frozen crossfade
                // stands still for the whole 2s animation.
                expect(held).to.be.lessThan(300)
                // The leaving box fades out too, rather than holding at 1.
                expect(exit).to.be.lessThan(0.9)
                // Like any crossfade, the leaving box stays opaque until
                // the arriving one is, so the background never shows.
                expect(cover).to.be.greaterThan(0.98)
            })
    })
})
