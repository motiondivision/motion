import { lazy, StrictMode, Suspense } from "react"

/**
 * Examples load on demand: some use names the package doesn't export, and
 * an eager import would stop every test page from loading.
 */
const examples = import.meta.glob("../../react/src/examples/*.tsx", {
    import: "App",
})
const tests = import.meta.glob("../../react/src/tests/*.tsx", {
    eager: true,
    import: "App",
})

const lazyExamples: Record<string, any> = {}
const lazyExample = (path: string) =>
    examples[path] &&
    (lazyExamples[path] ??= lazy(() =>
        (examples[path] as () => Promise<any>)().then((App) => ({
            default: App,
        }))
    ))

function App() {
    const url = new URL(window.location.href)
    const exampleId = url.searchParams.get("example")
    const testId = url.searchParams.get("test")

    const Module = exampleId
        ? lazyExample(`../../react/src/examples/${exampleId}.tsx`)
        : testId
        ? tests[`../../react/src/tests/${testId}.tsx`]
        : null

    if (Module) {
        return (
            <StrictMode>
                {exampleId ? (
                    <Suspense fallback={null}>
                        <Module />
                    </Suspense>
                ) : (
                    <Module />
                )}
            </StrictMode>
        )
    } else {
        return <ExampleList />
    }
}

const ExampleList = () => {
    return (
        <div>
            <h2>Motion Playground</h2>
            <p>
                You can edit any of these in the{" "}
                <code>dev/react/src/examples</code>
                folder.
            </p>
            <ul>
                {Object.keys(examples).map((name: string) => {
                    const segments = name.split("/")
                    const filename = segments[segments.length - 1].replace(
                        /\.tsx$/,
                        ""
                    )
                    return (
                        <li key={filename}>
                            <a href={`?example=${filename}`}>{filename}</a>
                        </li>
                    )
                })}
            </ul>
        </div>
    )
}

export default App
