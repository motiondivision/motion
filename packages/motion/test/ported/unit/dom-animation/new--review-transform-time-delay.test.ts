// Review R1: on the compositor path (independent transforms, `Track`),
// the `time` getter excludes the delay while the setter includes it, so
// `animation.time = animation.time` moves the playhead back by the delay
// and reading after setting gives a different value (S10 §39). Opacity
// (WAAPI) and objects (JSAnimation) read back what was set.
import { animate } from "motion"
import { fakeAnimation } from "../../../plus/fake-waapi"

beforeEach(() => {
  ;(Element.prototype as any).animate = fakeAnimation
})
afterEach(() => {
  delete (Element.prototype as any).animate
})

const nextTask = () => new Promise((r) => setTimeout(r, 20))

test.each([
  ["x", { x: 100 }],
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
