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
    /**
     * TypeScript served from source (the projection adapter) is lowered for
     * the Electron of the Cypress runs, which predates `||=` and `??=`.
     */
    esbuild: { target: "es2019" },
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
