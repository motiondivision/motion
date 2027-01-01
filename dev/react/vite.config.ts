import react from "@vitejs/plugin-react-swc"
import { defineConfig } from "vite"
import { compileForOldBrowsers } from "../inc/vite-old-browsers.mjs"

// https://vitejs.dev/config/
export default defineConfig({
    server: {
        port: parseInt(process.env.TEST_PORT || "9990"),
        hmr: false,
    },
    plugins: [react(), compileForOldBrowsers()],
})
