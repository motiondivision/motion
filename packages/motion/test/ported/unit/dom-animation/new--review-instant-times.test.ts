// Review R1: an instant animation (duration 0) keeps `times` from its
// options while createAnimation() reduces the keyframes to one, so the
// tween generator throws "Both input and output ranges must be the same
// length" and the value never changes. Sequences of zero-duration
// segments hit this through the timeline's `times`.
import { animate, MotionGlobalConfig } from "motion"
import { stepFrames } from "../../helpers/dom-frame-utils"

const errors: unknown[] = []
const onError = (e: unknown) => errors.push(e)

beforeEach(() => {
  errors.length = 0
  process.on("uncaughtException", onError)
  process.on("unhandledRejection", onError)
  MotionGlobalConfig.useManualTiming = true
})
afterEach(() => {
  process.off("uncaughtException", onError)
  process.off("unhandledRejection", onError)
  MotionGlobalConfig.useManualTiming = false
})

test("duration 0 with times sets the final keyframe", async () => {
  const o = { x: 0 }
  animate(o, { x: [0, 50, 100] }, { duration: 0, times: [0, 0.5, 1] })
  await stepFrames(50)
  expect(errors).toEqual([])
  expect(o.x).toBe(100)
})

test("a sequence of zero-duration segments completes", async () => {
  const o = { x: 0 }
  let finished = false
  animate([[o, { x: 100 }, { duration: 0 }]]).then(() => (finished = true))
  await stepFrames(100)
  expect(errors).toEqual([])
  expect(o.x).toBe(100)
  expect(finished).toBe(true)
})
