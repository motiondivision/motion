export const wrap = (min: number, max: number, v: number): number => {
    const r = max - min
    return ((((v - min) % r) + r) % r) + min
}
