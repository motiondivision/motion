// Review R1: `time` with a delay. Opacity (WAAPI) reads back what was
// set. On the compositor path (independent transforms) the getter counts
// from the end of the delay while the setter counts from the start, as
// the Playwright spec tests/animate/independent-transforms.spec.ts
// ("pause() and time with a delay") requires, so that case is kept.
import { animate } from "motion"
import { fakeAnimation } from "../../../plus/fake-waapi"

beforeEach(() => {
  ;(Element.prototype as any).animate = fakeAnimation
})
afterEach(() => {
  delete (Element.prototype as any).animate
})

const nextTask = () => new Promise((r) => setTimeout(r, 20))

test("x: time reads back from the end of the delay", async () => {
  const div = document.createElement("div")
  document.body.appendChild(div)
  const animation = animate(div, { x: 100 }, { duration: 1, delay: 0.5 })
  await nextTask()
  animation.pause()
  animation.time = 0.8
  expect(animation.time).toBeCloseTo(0.3)
})

test.each([
  ["opacity", { opacity: 0.5 }],
])("%s: time reads back what was set with a delay", async (_, keyframes) => {
  const div = document.createElement("div")
  document.body.appendChild(div)
  const animation = animate(div, keyframes, { duration: 1, delay: 0.5 })
  await nextTask()
  animation.pause()
  animation.time = 0.8
  expect(animation.time).toBeCloseTo(0.8)
  animation.time = animation.time
  expect(animation.time).toBeCloseTo(0.8)
})
