import path from "path"
import react from "@vitejs/plugin-react-swc"
import { defineConfig } from "vite"
import { compileForOldBrowsers } from "../inc/vite-old-browsers.mjs"

// https://vitejs.dev/config/
/**
 * The dev server doesn't bundle, so a page that imports all of
 * `motion/react` also loads the layout and drag files with the page.
 * Motion's own fetches of them are marked ?lazy, so a test can hold only
 * those back.
 */
const markFeatureFetches = () => ({
    name: "mark-motion-feature-fetches",
    transform(code: string, id: string) {
        if (!/motion-async\/loaders\.mjs/.test(id)) return
        return code.replace(/(import\('[^']+\.mjs)'/g, "$1?lazy'")
    },
})

export default defineConfig({
    server: {
        port: parseInt(process.env.TEST_PORT || "9991"),
        hmr: false,
    },
    plugins: [react(), markFeatureFetches(), compileForOldBrowsers()],
    resolve: {
        dedupe: ["react", "react-dom"],
        alias: {
            react: path.resolve(__dirname, "node_modules/react"),
            "react-dom": path.resolve(__dirname, "node_modules/react-dom"),
        },
    },
    optimizeDeps: {
        include: ["react", "react-dom", "@radix-ui/react-dialog"],
        force: true,
    },
})
