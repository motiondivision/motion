export const distance = (a: number, b: number): number => Math.abs(a - b)

export const distance2D = (
    a: { x: number; y: number },
    b: { x: number; y: number }
): number => Math.hypot(a.x - b.x, a.y - b.y)
