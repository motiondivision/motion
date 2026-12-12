// Ported from packages/motion-dom/src/utils/mix/__tests__/mix-array.test.ts
import { mix as mixArray } from "motion"

test("mixArray", () => {
    const a = [0, "100px 0px", "#fff"]
    const b = [50, "200px 100px", "#000"]

    const blender = mixArray(a, b)

    expect(blender(0)).toEqual([0, "100px 0px", "rgba(255, 255, 255, 1)"])
    expect(blender(1)).toEqual([50, "200px 100px", "rgba(0, 0, 0, 1)"])
    expect(blender(0.5)).toEqual([25, "150px 50px", "rgba(180, 180, 180, 1)"])
})
