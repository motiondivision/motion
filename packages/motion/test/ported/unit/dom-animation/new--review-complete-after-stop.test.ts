// Review R1: complete() after stop() fires onComplete on a stopped
// JSAnimation (Plus contract §73: stop() ends without onComplete; S10 §46:
// a stopped animation can't be restarted).
import { JSAnimation } from "motion"

test("complete() after stop() doesn't fire onComplete", () => {
  const onComplete = vi.fn()
  const animation = new JSAnimation({
    keyframes: [0, 100],
    duration: 100,
    onComplete,
  })
  animation.stop()
  animation.complete()
  expect(onComplete).not.toHaveBeenCalled()
})

// As in Motion 15, a stopped animation is idle.
test("pause() after stop() leaves the state idle", () => {
  const animation = new JSAnimation({ keyframes: [0, 100], duration: 100 })
  animation.stop()
  animation.pause()
  expect(animation.state).toBe("idle")
})
