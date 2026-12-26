import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import MagicString from "magic-string"
import ts from "typescript"

/**
 * Internal property names end in `_`, like `holdTime_`. The build gives
 * each one a short name, the same in every output, as user bundlers
 * can't shorten property names themselves.
 *
 * A short name is never an identifier, or a string that could be a
 * property name, anywhere in the shipped source of the packages, so it
 * can't meet a real property, nor a binding, of the same name. Names are only ever renamed
 * as a whole, so this is a plain rename of the output.
 */

const here = path.dirname(fileURLToPath(import.meta.url))
const packages = path.resolve(here, "..")
const otherPackages = ["motion-utils", "framer-motion", "motion"]

const isInternal = (name) => /^[A-Za-z$][\w$]*[A-Za-z0-9$]_$/.test(name)
const internalName = /(?<![\w$])[A-Za-z$][\w$]*[A-Za-z0-9$]_(?![\w$])/g

function sourceFiles(dir, files = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name)
        if (entry.isDirectory()) {
            entry.name !== "node_modules" && sourceFiles(file, files)
        } else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
            files.push(file)
        }
    }
    return files
}

/**
 * The identifiers of a source file once its types are removed, and its
 * strings that could be property names.
 */
function words(file, into) {
    let code = fs.readFileSync(file, "utf8")
    if (/\.tsx?$/.test(file)) {
        code = ts.transpileModule(code, {
            fileName: file,
            compilerOptions: {
                target: ts.ScriptTarget.ESNext,
                jsx: ts.JsxEmit.Preserve,
            },
        }).outputText
    }
    const scanner = ts.createScanner(
        ts.ScriptTarget.Latest,
        false,
        ts.LanguageVariant.JSX,
        code
    )
    for (
        let token = scanner.scan();
        token !== ts.SyntaxKind.EndOfFileToken;
        token = scanner.scan()
    ) {
        if (
            token === ts.SyntaxKind.Identifier ||
            token === ts.SyntaxKind.PrivateIdentifier ||
            token === ts.SyntaxKind.StringLiteral ||
            token === ts.SyntaxKind.NoSubstitutionTemplateLiteral ||
            (token >= ts.SyntaxKind.FirstKeyword &&
                token <= ts.SyntaxKind.LastKeyword)
        ) {
            into.add(scanner.getTokenValue() ?? scanner.getTokenText())
        }
    }
}

const first = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz$"
const rest = first + "0123456789_"

function* shortNames() {
    for (const a of first) yield a
    for (const a of first) for (const b of rest) yield a + b
    for (const a of first)
        for (const b of rest) for (const c of rest) yield a + b + c
}

/**
 * Short names for every internal name in motion-dom's source, the most
 * used first.
 */
export function internalNames() {
    const used = new Set(["constructor", "prototype", "arguments", "eval"])
    const counts = new Map()

    for (const file of sourceFiles(path.join(here, "src"))) {
        if (file.includes("__tests__")) continue
        words(file, used)
        const code = fs.readFileSync(file, "utf8")
        for (const [name] of code.matchAll(internalName)) {
            counts.set(name, (counts.get(name) || 0) + 1)
        }
    }

    /**
     * Other packages are built without these names, so they can't use
     * them.
     */
    for (const name of otherPackages) {
        const dir = path.join(packages, name, "src")
        if (!fs.existsSync(dir)) continue
        for (const file of sourceFiles(dir)) {
            if (file.includes("__tests__")) continue
            const found = new Set()
            words(file, found)
            for (const word of found) {
                used.add(word)
                if (counts.has(word) && isInternal(word)) {
                    throw new Error(
                        `${file} uses ${word}, a name internal to motion-dom`
                    )
                }
            }
        }
    }

    const names = [...counts.keys()].sort(
        (a, b) => counts.get(b) - counts.get(a) || (a < b ? -1 : 1)
    )
    const map = new Map()
    const short = shortNames()
    for (const name of names) {
        let next
        do next = short.next().value
        while (used.has(next))
        map.set(name, next)
    }
    return map
}

/**
 * The Rollup plugin.
 */
export function mangleInternal() {
    let map
    return {
        name: "mangle-internal",
        buildStart() {
            map ||= internalNames()
        },
        renderChunk(code) {
            const s = new MagicString(code)
            let hasChanged = false
            for (const match of code.matchAll(internalName)) {
                const short = map.get(match[0])
                if (!short) {
                    this.error(
                        `${match[0]} looks internal but isn't in motion-dom's source`
                    )
                }
                s.overwrite(match.index, match.index + match[0].length, short)
                hasChanged = true
            }
            return hasChanged
                ? { code: s.toString(), map: s.generateMap({ hires: true }) }
                : null
        },
    }
}
