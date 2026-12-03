import { readFileSync } from "fs"
import { join } from "path"

const root = join(__dirname, "../..")

/**
 * `motion/react` imports these entries. Tools that don't read a package's
 * `exports`, like TypeScript's "node" module resolution, find them through
 * a folder of the same name, which has to be published.
 */
describe("the entries that fetch features", () => {
    const { exports } = JSON.parse(
        readFileSync(join(root, "package.json"), "utf8")
    )
    const published = readFileSync(join(root, ".npmignore"), "utf8").split(
        /\r?\n/
    )

    test.each(["async", "async-client"])(
        "%s resolves without the exports map",
        (name) => {
            const entry = exports["./" + name]
            const stub = JSON.parse(
                readFileSync(join(root, name, "package.json"), "utf8")
            )

            expect(join(name, stub.types)).toBe(join(entry.types))
            expect(join(name, stub.main)).toBe(join(entry.require))
            expect(join(name, stub.module)).toBe(join(entry.import))
            expect(published).toContain(`!${name}/package.json`)
        }
    )
})
