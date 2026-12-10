import { invariant } from "motion-utils"
import type { AnimationPlaybackControls } from "../animation/types"
import { resize } from "../resize"
import { MotionScope, scopeMotion } from "../scope"
import { addToScope } from "../scope/active"
import { ElementOrSelector, resolveElements } from "../utils/resolve-elements"
import { createSegmenter, SegmentData, segment } from "./segment"

export interface SplitTextOptions {
    /**
     * Split words on this string instead of whitespace.
     */
    splitBy?: string

    /**
     * Don't split words into chars.
     */
    preserveHyphens?: boolean

    /**
     * Wrap each line in a block that clips its overflow, so lines, words
     * or chars can slide in from outside their line.
     */
    mask?: boolean

    charClass?: string
    wordClass?: string
    lineClass?: string
}

export interface SplitTextResult {
    chars: HTMLSpanElement[]
    words: HTMLSpanElement[]
    lines: HTMLSpanElement[]

    /**
     * Put the original nodes back and, with a callback, stop splitting
     * again.
     */
    revert: VoidFunction
}

/**
 * Called with each split, in a `scopeMotion()` scope rooted at the
 * element. The animations, gestures and listeners it starts are stopped
 * before the next split and on revert. Return an animation and the next
 * split's animation continues from its time, or return a function to run
 * before the next split and on revert.
 */
export type SplitTextCallback = (
    result: SplitTextResult
) => AnimationPlaybackControls | VoidFunction | void

/**
 * One piece of split content.
 */
interface Token {
    /**
     * Original inline ancestors, outermost first.
     */
    c?: Element[]
    /**
     * Grapheme.
     */
    g?: string
    /**
     * Node to insert as-is: separator, <br> or atomic element.
     */
    n?: Node
    /**
     * Delimiter (custom splitBy).
     */
    d?: boolean
    /**
     * Char index within its word.
     */
    x?: number
    /**
     * Word parts, if this token is a word.
     */
    w?: Token[]
    /**
     * Word index.
     */
    i?: number
    /**
     * Advance along the inline axis in the unsplit text, kerning included.
     */
    a?: number
}

const last = <T>(list: T[]) => list[list.length - 1]

/**
 * Right-to-left letters: Hebrew to Arabic Extended-A, their presentation
 * forms, and the right-to-left blocks beyond the BMP. Group 1 is set when
 * the first letter of a word is right-to-left; no match means no letters.
 */
const firstLetter =
    /^\P{L}*(?:([֐-ࣿיִ-ﻼ\u{10800}-\u{10fff}\u{1e800}-\u{1efff}])|\p{L})/u

/**
 * Scripts whose letters join or form conjuncts, so splitting a word into
 * inline-block chars breaks shaping: U+0600-U+109F (Arabic, Syriac, Thaana,
 * N'Ko, Samaritan, Mandaic, Indic scripts, Sinhala, Thai, Lao, Tibetan,
 * Myanmar), U+1780-U+18AF (Khmer, Mongolian), Adlam and Hanifi Rohingya.
 */
const joining = /[؀-႟ក-᢯\p{sc=Adlm}\p{sc=Rohg}]/u

/**
 * Scripts written without spaces between words: Thai, Lao, Myanmar,
 * Khmer, kana and CJK ideographs.
 */
const unspaced = /[฀-໿က-႟ក-៿぀-ヿ㐀-鿿]/

/**
 * How far past its box each char or word paints a background-clip: text
 * background.
 */
const bleed = "0.25em"

function createSpan(className?: string, index?: number) {
    const span = document.createElement("span")

    if (className) span.className = className
    if (index! >= 0) span.dataset.index = index + ""

    /**
     * Inline-blocks inherit text-indent, which would indent every word.
     */
    span.style.display = "inline-block"
    span.style.textIndent = "0"

    return span
}

/**
 * Append node to root, inside clones of chain. Clones already open on the
 * stack are reused, so adjacent nodes with the same ancestors share them.
 */
function put(
    stack: [Element, Element][],
    root: Element,
    chain: Element[],
    node: Node
) {
    let i = 0
    while (stack[i] && stack[i][0] === chain[i]) i++
    stack.length = i
    let parent = i ? stack[i - 1][1] : root
    for (; i < chain.length; i++) {
        const clone = chain[i].cloneNode() as Element
        parent.appendChild(clone)
        stack.push([chain[i], (parent = clone)])
    }
    parent.appendChild(node)
}

/**
 * Use the last client rect: at a line break, a range also returns an
 * empty rect at the end of the previous line.
 */
const rectOf = (target: Range | Element) =>
    last(Array.from(target.getClientRects())) || ({} as DOMRect)

function split(
    element: HTMLElement,
    {
        splitBy = " ",
        preserveHyphens = false,
        mask = false,
        charClass = "split-char",
        wordClass = "split-word",
        lineClass = "split-line",
    }: SplitTextOptions
): SplitTextResult {
    /**
     * Hidden word copies are drawn from their data-split-label attribute,
     * once per document or shadow root.
     */
    const root = element.getRootNode() as ParentNode & { head?: HTMLElement }
    if (!root.querySelector("style[data-split-label]")) {
        const sheet = document.createElement("style")
        sheet.dataset.splitLabel = ""
        sheet.textContent =
            "[data-split-label]{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}[data-split-label]::before{content:attr(data-split-label)}"
        ;(root.head || root).append(sheet)
    }

    const original = Array.from(element.childNodes)
    const style = getComputedStyle(element)
    const horizontal = !/^[vs]/.test(style.writingMode)
    const rl = /rl$/.test(style.writingMode)
    const custom = splitBy !== " "
    const range = document.createRange()

    /**
     * Read: walk the original DOM and measure each grapheme. Nothing is
     * written until every measurement is done.
     */
    let line: Token[] = []
    const lines = [line]
    let word: Token | undefined
    let pending: Token | undefined
    let lineEnd = -Infinity
    let force = true
    let wordIndex = -1
    let charIndex = 0
    let prev: Token | undefined
    let prevStart = 0

    /**
     * A grapheme's advance is the distance to the start of the next thing
     * on its line. WebKit rounds a range's rect out to whole pixels, so a
     * grapheme's own rect is up to 2px too wide, but the starts are off by
     * under 1px and don't add up. Right to left, the distance is the
     * later one's advance.
     */
    const step = (rect: DOMRect, token: Token) => {
        const start = horizontal ? rect.left : rect.top
        const gap = start - prevStart
        if (prev && gap) gap > 0 ? (prev.a = gap) : (token.a = -gap)
        prev = token
        prevStart = start
    }

    const add = (target: Range | Element, token: Token, source: Node) => {
        const rect = rectOf(target)

        /**
         * Position along the block axis, in block flow direction.
         */
        const size = horizontal ? rect.height : rect.width
        const start = horizontal ? rect.top : rl ? -rect.right : rect.left

        /**
         * New line when this grapheme's centre is past the far edge of the
         * current line. Words stay in DOM order, so RTL text works.
         */
        if (force || (size && start + size / 2 > lineEnd)) {
            if (line.length) {
                lines.push((line = []))
                pending = undefined

                /**
                 * The word breaks across lines: continue it in a new word
                 * span with the same index. Show the hyphen the browser drew.
                 */
                if (word) {
                    const end = last(word.w!)
                    if (end.g === "­") {
                        end.g = "-"
                    } else if (
                        /\p{L}/u.test(end.g || "") &&
                        /^\p{Ll}/u.test(token.g || "") &&
                        getComputedStyle(source.parentElement!).hyphens ===
                            "auto"
                    ) {
                        word.w!.push({ c: end.c, g: "-", x: charIndex++ })
                    }
                    line.push((word = { w: [], i: word.i }))
                }
            }
            force = false
            lineEnd = -Infinity
            prev = undefined
        }
        if (size) lineEnd = Math.max(lineEnd, start + size)

        if (!word) {
            if (pending && line.length) line.push(pending)
            line.push((word = { w: [], i: ++wordIndex }))
            charIndex = 0
        }
        pending = undefined
        if (token.g) {
            token.x = charIndex++
            token.a = horizontal ? rect.width : rect.height
        }
        step(rect, token)
        word.w!.push(token)
    }

    const walk = (parent: Node, chain: Element[]) => {
        for (const node of Array.from(parent.childNodes)) {
            if (node.nodeType === 3) {
                const text = (node as Text).data
                let offset = 0
                const addText = (g: string, d?: boolean) => {
                    range.setStart(node, offset)
                    range.setEnd(node, (offset += g.length))
                    add(range, { c: chain, g, d }, node)
                }

                text.split(custom ? splitBy : /[ \t\n\r\f]+/).forEach(
                    (piece, i) => {
                        if (i) {
                            custom
                                ? addText(splitBy, true)
                                : (pending ||= { c: chain, n: new Text(" ") })
                            word = undefined
                        }
                        range.setStart(node, offset)
                        range.setEnd(
                            node,
                            (offset = text.indexOf(piece, offset))
                        )

                        /**
                         * The space ends the word before it.
                         */
                        if (i && !custom) step(rectOf(range), pending!)

                        /**
                         * Chinese, Japanese and South East Asian scripts
                         * have no spaces: find their words with a word
                         * segmenter. Punctuation joins the word before.
                         */
                        const words = unspaced.test(piece)
                            ? createSegmenter("word")
                            : undefined
                        for (const { segment: part, isWordLike } of words
                            ? words.segment(piece)
                            : ([{ segment: piece }] as SegmentData[])) {
                            if (isWordLike) word = undefined
                            for (const g of segment(part)) addText(g)
                        }
                    }
                )
            } else if (node.nodeName === "BR") {
                line.push({ c: chain, n: node.cloneNode() })
                word = pending = undefined
                force = true
            } else if (node instanceof HTMLElement && node.firstChild) {
                walk(node, [...chain, node])
            } else if (node.nodeType === 1) {
                add(
                    node as Element,
                    { c: chain, n: node.cloneNode(true) },
                    node
                )
            }
        }
    }

    walk(element, [])

    const justify = style.textAlign === "justify"
    const rtlBase = style.direction === "rtl"

    /**
     * Write: build line, word and char spans.
     */
    const result: SplitTextResult = {
        chars: [],
        words: [],
        lines: [],
        revert: () => element.replaceChildren(...original),
    }
    const { chars, words } = result

    /**
     * Blocks put in the element: lines, or their masks.
     */
    const blocks: HTMLSpanElement[] = []

    /**
     * Words not split into chars, which draw their own text.
     */
    const wholeWords: HTMLSpanElement[] = []

    /**
     * Each char's advance in the unsplit text, kerning included.
     */
    const advances: number[] = []

    /**
     * Spaces between words, with their width in the unsplit text and the
     * word after them.
     */
    const spaces: [Node, number, HTMLElement][] = []
    let space: Token | undefined

    lines
        .filter((tokens) => tokens.length)
        .forEach((tokens, lineIndex, all) => {
            const lineSpan = createSpan(lineClass, lineIndex)
            const lineStyle = lineSpan.style
            const lineStack: [Element, Element][] = []
            let block = lineSpan

            /**
             * Block lines keep the original line breaks and stop short
             * lines (e.g. after <br>) joining up.
             */
            lineStyle.display = "block"
            lineStyle.whiteSpace = "nowrap"

            /**
             * A mask is a block around the line that clips what moves
             * outside it. overflow: clip, unlike hidden, doesn't make a
             * scroll container.
             */
            if (mask) {
                block = createSpan(lineClass + "-mask")
                block.style.display = "block"
                block.style.overflow = "clip"
                block.appendChild(lineSpan)
            }

            if (!lineIndex) block.style.textIndent = lineStyle.textIndent = ""

            /**
             * A block's only line is its last line, so justify it unless it
             * really is the last line or ends with <br>.
             */
            if (
                justify &&
                lineIndex < all.length - 1 &&
                last(tokens).n?.nodeName !== "BR"
            ) {
                lineStyle.textAlignLast = "justify"
            }

            for (const token of tokens) {
                let node = token.n!
                let chain = token.c!
                let mark: Text | undefined
                const parts = token.w

                if (parts) {
                    const wordSpan = createSpan(wordClass, token.i)
                    if (space) spaces.push([space.n!, space.a!, wordSpan])
                    const wordStack: [Element, Element][] = []
                    const charCount = chars.length
                    const text = parts.map((part) => part.g).join("")
                    const splitChars = !preserveHyphens && !joining.test(text)

                    /**
                     * The word sits inside the ancestors all its parts share.
                     */
                    chain = parts[0].c!
                    let shared = 0
                    while (
                        shared < chain.length &&
                        parts.every((part) => part.c![shared] === chain[shared])
                    ) {
                        shared++
                    }
                    chain = chain.slice(0, shared)

                    for (const part of parts) {
                        let partNode = part.n
                        if (part.g === "­") continue
                        if (!partNode) {
                            if (part.d || splitChars) {
                                const charSpan = createSpan(
                                    part.d
                                        ? `${charClass}-delimiter`
                                        : charClass,
                                    part.d ? undefined : part.x
                                )
                                charSpan.textContent = part.g!
                                advances.push(part.a!)
                                chars.push(charSpan)
                                partNode = charSpan
                            } else {
                                partNode = new Text(part.g)
                            }
                        }
                        put(
                            wordStack,
                            wordSpan,
                            part.c!.slice(shared),
                            partNode
                        )
                    }

                    /**
                     * Merge text so joining scripts shape as one run.
                     */
                    wordSpan.normalize()
                    wordSpan.dir = "auto"

                    /**
                     * Screen readers read inline-block chars one by one, and
                     * many ignore aria-label on generic elements. So hide a
                     * word split into chars and put its text, visually
                     * hidden, just before it. Links and headings then read
                     * whole words and get their names from their content.
                     * The copy is CSS generated content, so it isn't copied
                     * with the selection or part of textContent.
                     */
                    if (chars.length > charCount) {
                        const label = document.createElement("span")
                        label.dataset.splitLabel = text.replace(/­/g, "")
                        put(lineStack, lineSpan, chain, label)
                        wordSpan.setAttribute("aria-hidden", "true")
                    }
                    words.push(wordSpan)
                    if (!splitChars) wholeWords.push(wordSpan)
                    node = wordSpan

                    /**
                     * Inline-blocks are neutral to the bidi algorithm, so a
                     * run of words against the base direction would reverse.
                     * Fence such words with marks of their own direction.
                     */
                    const letter = firstLetter.exec(text)
                    if (letter && !letter[1] === rtlBase) {
                        mark = new Text(rtlBase ? "‎" : "‏")
                        put(lineStack, lineSpan, chain, mark)
                    }
                }

                space = parts ? undefined : token
                put(lineStack, lineSpan, chain, node)
                if (mark) put(lineStack, lineSpan, chain, mark.cloneNode())
            }

            result.lines.push(lineSpan)
            blocks.push(block)
        })

    element.replaceChildren(...blocks)

    /**
     * A char on its own loses kerning with its neighbours, so size it to
     * its advance in the unsplit text. Range rects don't say where a
     * kerned char starts (Chrome on macOS splits the kerning between both
     * chars), so size a char to its width together with the next char,
     * less the next char's own width. The last char of a run takes what's
     * left of the run's advance, so runs keep their place.
     */
    const texts = chars.map((char) => char.textContent)
    const measure = () =>
        chars.map((char) => rectOf(char)[horizontal ? "width" : "height"])
    const single = measure()
    chars.forEach(
        (char, i) =>
            char.nextSibling === chars[i + 1] &&
            (char.textContent += texts[i + 1]!)
    )
    let carry = 0
    measure().forEach((size, i) => {
        const char = chars[i]
        const advance = advances[i] + carry
        if (char.textContent !== texts[i]) {
            char.textContent = texts[i]
            size -= single[i + 1]
        } else size = advance

        /**
         * No layout (e.g. display: none): leave the char unsized.
         */
        if (!(size >= 0)) return
        carry = advance - size
        char.style.inlineSize = size + "px"
    })

    /**
     * A space on its own loses kerning with the letter after it. Move the
     * word after it to where it was.
     */
    spaces
        .map(([node, width]) => {
            range.selectNode(node)
            return width - rectOf(range).width
        })
        .forEach(
            (shift, i) =>
                shift && (spaces[i][2].style.marginInlineStart = shift + "px")
        )

    /**
     * background-clip: text paints the container's background through its
     * text, but not through a transformed descendant, so animated chars
     * vanish. Give each leaf its own slice of the background instead.
     */
    if (/text/.test(style.backgroundClip + style.webkitBackgroundClip)) {
        const box = element.getBoundingClientRect()
        const leaves = [...chars, ...wholeWords]

        /**
         * A leaf paints its background only inside its own box, so glyph
         * parts that overhang it, like the bar of a T next to an e, lose
         * their colour. Pad each leaf so it paints past its box, and pull
         * the padding back with negative margins so nothing moves.
         */
        leaves.forEach(
            (leaf) =>
                (leaf.style.cssText += `box-sizing:content-box;padding:${bleed};margin:-${bleed};margin-inline-start:calc(${
                    leaf.style.marginInlineStart || "0px"
                } - ${bleed})`)
        )

        leaves
            .map((leaf) => leaf.getBoundingClientRect())
            .forEach(
                ({ left, top }, i) =>
                    (leaves[i].style.cssText += `background:${
                        style.backgroundImage
                    } ${box.left - left}px ${box.top - top}px/${box.width}px ${
                        box.height
                    }px;background-clip:text;-webkit-background-clip:text`)
            )
    }

    return result
}

/**
 * Splits the text of an element into chars, words and lines. Inline
 * elements (links, emphasis, <br> etc.) are kept: each word and char sits
 * inside clones of its original inline ancestors.
 *
 * Lines are read from the layout before splitting. With a callback,
 * splitText splits again whenever the element's width changes or a font
 * loads, and calls the callback with the new chars, words and lines.
 * What the callback starts is stopped before each split. Inside a
 * scopeMotion() scope, stopping the scope also reverts the split.
 * Without a callback, call revert() before splitting the same element
 * again.
 *
 * revert() puts back the element's original child nodes, not copies, so
 * frameworks like React keep the nodes they own.
 *
 * ```js
 * splitText("h1", ({ words }) =>
 *     animate(words, { y: ["100%", 0] }, { delay: stagger(0.05) }),
 *     { mask: true }
 * )
 * ```
 */
export function splitText(
    elementOrSelector: ElementOrSelector,
    options?: SplitTextOptions
): SplitTextResult
export function splitText(
    elementOrSelector: ElementOrSelector,
    onSplit: SplitTextCallback,
    options?: SplitTextOptions
): SplitTextResult
export function splitText(
    elementOrSelector: ElementOrSelector,
    onSplit?: SplitTextCallback | SplitTextOptions,
    options: SplitTextOptions = {}
): SplitTextResult {
    if (typeof onSplit !== "function") {
        options = onSplit || options
        onSplit = undefined
    }

    const [element] = resolveElements(elementOrSelector) as HTMLElement[]

    invariant(Boolean(element), "Element not found")

    const result = split(element, options)

    if (onSplit) {
        /**
         * Reverting puts back the same original nodes, so the first
         * split's revert undoes any later split too.
         */
        const undo = result.revert
        let returned: ReturnType<SplitTextCallback>
        let scope: MotionScope
        let width: number | undefined

        const end = () =>
            typeof returned === "function" ? returned() : returned?.stop()

        /**
         * Run the callback in a scope rooted at the element, so the
         * animations, gestures and listeners it starts are stopped
         * together before the next split.
         */
        const run = () =>
            (scope = scopeMotion(element, () => {
                returned = (onSplit as SplitTextCallback)(result)
                return end
            }))

        const update = () => {
            const time = (returned as AnimationPlaybackControls)?.time
            scope.cancel()
            undo()
            Object.assign(result, split(element, options), { revert })
            run()
            if (time && returned && typeof returned !== "function") {
                returned.time = time
            }
        }

        const stopResize = resize(element, (_, info) => {
            if (width !== undefined && info.width !== width) update()
            width = info.width
        })
        const fonts = document.fonts
        fonts?.addEventListener("loadingdone", update)

        const revert = addToScope(() => {
            stopResize()
            fonts?.removeEventListener("loadingdone", update)
            scope.cancel()
            undo()
        })
        result.revert = revert
        run()
    }

    return result
}
