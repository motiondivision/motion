export const clamp = (min: number, max: number, v: number): number =>
    v > max ? max : v < min ? min : v
