// animate([]) plays an empty sequence, which finishes at once, rather
// than throwing for an empty element list.
import { animate } from "motion"

test("an empty sequence finishes", async () => {
  let finished = false
  animate([]).then(() => (finished = true))
  await new Promise((r) => setTimeout(r, 20))
  expect(finished).toBe(true)
})
