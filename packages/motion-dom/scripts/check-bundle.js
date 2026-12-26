const path = require("path")
const { readFileSync } = require("fs")
const ts = require("typescript")

const dist = path.join(__dirname, "../", "dist")
const file = readFileSync(path.join(dist, "index.d.ts"), "utf8")

if (file.includes(`"react"`)) {
    throw new Error("DOM bundle includes reference to React")
}

/**
 * mangle.mjs shortens names that end in `_`, so none can be in the types,
 * and the methods the types give each exported class have to exist.
 */
const bundle = require(path.join(dist, "cjs/index.js"))
const problems = []

const has = (node, kind) => node.modifiers?.some((m) => m.kind === kind)

ts.forEachChild(
    ts.createSourceFile("index.d.ts", file, ts.ScriptTarget.Latest, true),
    function visit(node) {
        const { name, parent } = node
        if (
            name &&
            (ts.isClassElement(node) || ts.isTypeElement(node)) &&
            !has(node, ts.SyntaxKind.PrivateKeyword)
        ) {
            const member = name.getText()
            const owner = parent.name?.text
            if (/[A-Za-z0-9]_$/.test(member)) {
                problems.push(
                    `${owner}.${member} is shortened, so mark it @internal`
                )
            } else if (
                ts.isMethodDeclaration(node) &&
                !has(node, ts.SyntaxKind.StaticKeyword) &&
                !has(node, ts.SyntaxKind.AbstractKeyword) &&
                !node.questionToken &&
                bundle[owner] &&
                !(member in bundle[owner].prototype)
            ) {
                problems.push(`${owner}.${member}() isn't in the bundle`)
            }
        }
        ts.forEachChild(node, visit)
    }
)

if (problems.length) throw new Error(problems.join("\n"))
