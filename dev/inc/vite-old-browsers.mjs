import { transformWithEsbuild } from "vite"

/**
 * Cypress runs the dev pages in a browser that can't parse ES2021, which
 * the built packages use. Vite's dev server serves them as they are, so
 * this compiles them down first.
 */
export const compileForOldBrowsers = () => ({
    name: "compile-for-old-browsers",
    apply: "serve",
    transform(code, id) {
        const file = id.split("?")[0]
        if (!/\/packages\/[^/]+\/dist\/.*\.m?js$/.test(file)) return
        return transformWithEsbuild(code, file, { target: "es2020" })
    },
})
