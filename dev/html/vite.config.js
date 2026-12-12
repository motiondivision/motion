import { defineConfig } from "vite"
import { motionAliases } from "../inc/motion-aliases.mjs"

// https://vitejs.dev/config/
export default defineConfig({
    server: {
        port: 8000,
        hmr: false,
    },
    resolve: {
        alias: motionAliases,
    },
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
