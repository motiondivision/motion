// Review R1: complete() on a WAAPI animation with `repeat: Infinity` calls
// Animation.finish(), which throws InvalidStateError for an infinite
// effect end (Web Animations §4.4.15, "finish an animation"). The JS
// engine completes the same animation without throwing.
import { NativeAnimation } from "motion"
import { fakeAnimation } from "../../../plus/fake-waapi"

beforeEach(() => {
  ;(Element.prototype as any).animate = function (k: any, o: any) {
    const animation = fakeAnimation.call(this, k, o)
    const finish = animation.finish
    animation.finish = () => {
      if (o.iterations === Infinity && animation.playbackRate > 0) {
        throw new DOMException("infinite end", "InvalidStateError")
      }
      finish()
    }
    return animation
  }
})
afterEach(() => {
  delete (Element.prototype as any).animate
})

test("complete() with repeat: Infinity doesn't throw", () => {
  const element = document.createElement("div")
  const animation = new NativeAnimation({
    element,
    name: "opacity",
    keyframes: [0, 1],
    duration: 1000,
    repeat: Infinity,
  })
  expect(() => animation.complete()).not.toThrow()
})
