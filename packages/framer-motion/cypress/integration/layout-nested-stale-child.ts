function expectNoTransform(id: string) {
    cy.get(`#${id}`).then(($el) => {
        const { transform } = getComputedStyle($el[0])
        expect(transform, `#${id} transform`).to.equal("none")
    })
}

function expectInsideCard(id: string) {
    cy.get("#card").then(($card) => {
        const card = $card[0].getBoundingClientRect()
        cy.get(`#${id}`).then(($el) => {
            const box = $el[0].getBoundingClientRect()
            expect(box.left, `#${id} left`).to.be.at.least(card.left - 1)
            expect(box.top, `#${id} top`).to.be.at.least(card.top - 1)
            expect(box.right, `#${id} right`).to.be.at.most(card.right + 1)
            expect(box.bottom, `#${id} bottom`).to.be.at.most(card.bottom + 1)
        })
    })
}

function setHover(hover: boolean) {
    cy.window()
        .its("setHover")
        .then((set: any) => set(hover))
}

describe("Nested layout children", () => {
    beforeEach(() => {
        cy.visit("?test=layout-nested-stale-child")
        setHover(true)
        cy.wait(600).get("#move").trigger("click").wait(150)
        setHover(false)
        cy.wait(2500)
    })

    it("Don't keep a stale transform when an ancestor animation outlasts theirs", () => {
        expectNoTransform("art")
        expectNoTransform("badge")
    })

    it("Move with the card when the ancestor animates again", () => {
        cy.get("#move").trigger("click").wait(500)
        expectInsideCard("art")
        expectInsideCard("badge")
        cy.wait(2000)
        expectNoTransform("art")
        expectNoTransform("badge")
    })
})
