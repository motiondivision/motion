import path from "path"
import react from "@vitejs/plugin-react-swc"
import { defineConfig } from "vite"
// @ts-ignore
import { markFeatureFetches, motionAliases } from "../inc/motion-aliases.mjs"

// https://vitejs.dev/config/
export default defineConfig({
    server: {
        port: parseInt(process.env.TEST_PORT || "9991"),
        hmr: false,
    },
    plugins: [react(), markFeatureFetches()],
    resolve: {
        dedupe: ["react", "react-dom"],
        alias: [
            ...motionAliases,
            {
                find: /^react(\/.*)?$/,
                replacement:
                    path.resolve(__dirname, "node_modules/react") + "$1",
            },
            {
                find: /^react-dom(\/.*)?$/,
                replacement:
                    path.resolve(__dirname, "node_modules/react-dom") + "$1",
            },
        ],
    },
    optimizeDeps: {
        include: ["react", "react-dom", "@radix-ui/react-dialog"],
        force: true,
    },
})
