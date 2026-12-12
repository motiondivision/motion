/**
 * A value type parses, tests and prints one kind of CSS value.
 */
export interface ValueType<V = any> {
    test: (v: any) => boolean
    parse: (v: any) => V
    transform?: (v: V) => string | number
    default?: string | number
    getAnimatableNone?: (v: any) => string | number
}

/**
 * A parsed colour: [red, green, blue, alpha], channels 0-255, alpha 0-1.
 */
export type RGBA = number[]
