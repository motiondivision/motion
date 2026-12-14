// Review R1: `time` with a delay. The getter counts from the end of the
// delay while the setter counts from the start, as in Motion 15 and the
// Playwright spec tests/animate/independent-transforms.spec.ts ("pause()
// and time with a delay").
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

// As in Motion 15, every engine reads time from the end of the delay.
test.each([
  ["opacity", { opacity: 0.5 }],
  ["width", { width: 50 }],
])("%s: time reads back from the end of the delay", async (_, keyframes) => {
  const div = document.createElement("div")
  document.body.appendChild(div)
  const animation = animate(div, keyframes, { duration: 1, delay: 0.5 })
  await nextTask()
  animation.pause()
  animation.time = 0.8
  expect(animation.time).toBeCloseTo(0.3)
  animation.time = 0.2
  expect(animation.time).toBe(0)
})
