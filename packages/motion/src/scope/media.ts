import { invariant } from "../utils/errors"

const keywords: Record<string, string> = {
    reducedMotion: "(prefers-reduced-motion: reduce)",
    motion: "(prefers-reduced-motion: no-preference)",
    dark: "(prefers-color-scheme: dark)",
    light: "(prefers-color-scheme: light)",
    hover: "((hover: hover) and (pointer: fine))",
    touch: "(pointer: coarse)",
    portrait: "(orientation: portrait)",
    landscape: "(orientation: landscape)",
}

/**
 * Turns a shorthand such as `">=800 !touch"` into a media query. Tokens are
 * width comparisons (`>=N`, `>N`, `<=N`, `<N`, px by default) or keywords;
 * all must hold, `!` negates one. Strings with `(` are media queries
 * already and pass through.
 */
export const toMediaQuery = (shorthand: string): string =>
    shorthand.includes("(")
        ? shorthand
        : shorthand
              .trim()
              .replace(/([<>]=?)\s+/g, "$1")
              .split(/\s+/)
              .map((token) => {
                  const not = token[0] === "!"
                  if (not) token = token.slice(1)
                  const width = /^([<>]=?)([\d.]+)(\D*)$/.exec(token)
                  const query = width
                      ? `(width ${width[1]} ${width[2]}${width[3] || "px"})`
                      : keywords[token]
                  if (process.env.NODE_ENV !== "production") {
                      invariant(
                          !!query,
                          `Unknown matchMedia shorthand "${token}"`
                      )
                  }
                  return not ? `(not ${query})` : query
              })
              .join(" and ")
