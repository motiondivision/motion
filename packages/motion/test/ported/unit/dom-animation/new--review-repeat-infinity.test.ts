// Review R1: `repeat: Infinity` must never finish (S11 #19). JSAnimation
// decides `done` from the generator's own state when the total is
// Infinity, which is true at the end of every iteration (and during every
// repeatDelay), so the animation finishes after one iteration.
import { animate, JSAnimation, MotionGlobalConfig } from "motion"
import { stepFrames } from "../../helpers/dom-frame-utils"

const manualDriver = () => {
  let now = 0
  let update: ((t: number) => void) | null = null
  return {
    driver: (u: (t: number) => void) => ({
      start: () => (update = u),
      stop: () => (update = null),
      now: () => now,
    }),
    step: (ms: number) => {
      now += ms
      update?.(now)
    },
  }
}

beforeEach(() => {
  MotionGlobalConfig.useManualTiming = true
})
afterEach(() => {
  MotionGlobalConfig.useManualTiming = false
})

describe("repeat: Infinity never finishes", () => {
  test("JSAnimation, three keyframes with repeatDelay", () => {
    const m = manualDriver()
    const animation = new JSAnimation({
      keyframes: [0, 50, 100],
      duration: 100,
      repeat: Infinity,
      repeatDelay: 100,
      ease: "linear",
      driver: m.driver,
    })
    for (let i = 0; i < 50; i++) m.step(10)
    expect(animation.state).toBe("running")
  })

  test("JSAnimation, spring", () => {
    const m = manualDriver()
    const animation = new JSAnimation({
      keyframes: [0, 100],
      type: "spring",
      repeat: Infinity,
      driver: m.driver,
    })
    for (let i = 0; i < 400; i++) m.step(10)
    expect(animation.state).toBe("running")
  })

  test("animate() keyframes", async () => {
    const o = { x: 0 }
    let finished = false
    animate(o, { x: [0, 50, 100] }, {
      duration: 0.1,
      repeat: Infinity,
      ease: "linear",
    }).then(() => (finished = true))
    await stepFrames(2000, 10)
    expect(finished).toBe(false)
  })

  test("animate() spring", async () => {
    const o = { x: 0 }
    let finished = false
    animate(o, { x: 100 }, { type: "spring", repeat: Infinity }).then(
      () => (finished = true)
    )
    await stepFrames(5000)
    expect(finished).toBe(false)
  })

  test("sequence", async () => {
    const o = { x: 0 }
    let finished = false
    animate(
      [
        [o, { x: 100 }, { duration: 0.1 }],
        [o, { x: 0 }, { duration: 0.1 }],
      ],
      { repeat: Infinity }
    ).then(() => (finished = true))
    await stepFrames(1000, 10)
    expect(finished).toBe(false)
  })
})
