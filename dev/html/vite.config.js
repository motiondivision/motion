import { defineConfig } from "vite"
import { compileForOldBrowsers } from "../inc/vite-old-browsers.mjs"

// https://vitejs.dev/config/
export default defineConfig({
    server: {
        port: 8000,
        hmr: false,
    },
    plugins: [compileForOldBrowsers()],
    build: {
        rollupOptions: {
            input: [
                "index.html",
                "three-animate.html",
                "three-effects.html",
                "three-tsl.html",
                "three-xr.html",
                "vgpu.html",
                "vgpu-scene.html",
            ],
        },
    },
})
