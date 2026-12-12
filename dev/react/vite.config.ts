import react from "@vitejs/plugin-react-swc"
import { defineConfig } from "vite"
// @ts-ignore
import { markFeatureFetches, motionAliases } from "../inc/motion-aliases.mjs"

// https://vitejs.dev/config/
export default defineConfig({
    server: {
        port: parseInt(process.env.TEST_PORT || "9990"),
        hmr: false,
    },
    plugins: [react(), markFeatureFetches()],
    resolve: {
        alias: motionAliases,
    },
})
