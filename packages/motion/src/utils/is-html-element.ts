const isObject = (v: unknown): v is Record<string, any> =>
    typeof v === "object" && v !== null

export const isHTMLElement = (v: unknown): v is HTMLElement =>
    isObject(v) && "offsetHeight" in v && !("ownerSVGElement" in v)

export const isSVGElement = (v: unknown): v is SVGElement =>
    isObject(v) && "ownerSVGElement" in v
