export interface SegmentData {
    segment: string
    isWordLike?: boolean
}

interface Segmenter {
    segment(text: string): Iterable<SegmentData>
}

/**
 * Intl.Segmenter, where the browser has it.
 */
export const createSegmenter = (
    granularity: "grapheme" | "word"
): Segmenter | undefined => {
    const Constructor = (Intl as any).Segmenter
    return Constructor && new Constructor(undefined, { granularity })
}

let graphemes: Segmenter | undefined

/**
 * Split text into user-perceived characters (grapheme clusters).
 * Falls back to code points where Intl.Segmenter is unavailable.
 */
export function segment(text: string): string[] {
    graphemes ||= createSegmenter("grapheme")
    return graphemes
        ? Array.from(graphemes.segment(text), (s) => s.segment)
        : Array.from(text)
}
