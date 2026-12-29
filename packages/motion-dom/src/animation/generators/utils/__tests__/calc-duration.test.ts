import { calcGeneratorDuration } from "../calc-duration"

describe("calcGeneratorDuration", () => {
    const generator = {
        calculatedDuration: null,
        next: (t: number) => ({ value: t, done: t >= 100 }),
    }

    test("counts a generator that settles exactly at the limit", () => {
        expect(calcGeneratorDuration(generator, 50, 100)).toBe(100)
    })

    test("samples the limit without stepping past it", () => {
        const samples: number[] = []
        expect(calcGeneratorDuration(generator, 40, 95, samples)).toBe(Infinity)
        expect(samples).toEqual([0, 40, 80, 95])
    })
})

test("a non-positive step can't trap a generator at its start", () => {
    let calls = 0
    const next = (t: number) => ({ value: t, done: ++calls > 3 })
    expect(calcGeneratorDuration({ calculatedDuration: null, next }, 0)).toBe(
        Infinity
    )
    expect(calls).toBe(1)
})
