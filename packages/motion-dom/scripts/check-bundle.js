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
 * and the methods and accessors the types give an exported class, or a
 * class it extends, have to exist.
 */
const bundle = require(path.join(dist, "cjs/index.js"))
const problems = []
const classes = new Map()

const has = (node, kind) => node.modifiers?.some((m) => m.kind === kind)
const isPrivate = (node) => has(node, ts.SyntaxKind.PrivateKeyword)

const types = ts.createSourceFile(
    "index.d.ts",
    file,
    ts.ScriptTarget.Latest,
    true
)

ts.forEachChild(types, function visit(node) {
    if (ts.isClassDeclaration(node)) classes.set(node.name.text, node)

    if (
        node.name &&
        (ts.isClassElement(node) || ts.isTypeElement(node)) &&
        !isPrivate(node) &&
        /[A-Za-z0-9]_$/.test(node.name.getText())
    ) {
        problems.push(
            `${
                node.parent.name?.text
            }.${node.name.getText()} is shortened, so mark it @internal`
        )
    }

    ts.forEachChild(node, visit)
})

for (const name of classes.keys()) {
    if (!bundle[name]) continue

    let owner = classes.get(name)
    while (owner) {
        for (const member of owner.members) {
            if (
                (ts.isMethodDeclaration(member) || ts.isAccessor(member)) &&
                !member.questionToken &&
                !isPrivate(member) &&
                !has(member, ts.SyntaxKind.StaticKeyword) &&
                !has(member, ts.SyntaxKind.AbstractKeyword) &&
                !(member.name.getText() in bundle[name].prototype)
            ) {
                problems.push(
                    `${name}.${member.name.getText()} isn't in the bundle`
                )
            }
        }
        const parent = owner.heritageClauses?.find(
            ({ token }) => token === ts.SyntaxKind.ExtendsKeyword
        )
        owner = classes.get(parent?.types[0].expression.getText())
    }
}

if (problems.length) throw new Error(problems.join("\n"))
