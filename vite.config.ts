import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    port: 3000,
    host: true, // listen on 0.0.0.0 so other devices on your LAN can connect
    strictPort: true, // fail loudly instead of silently switching to 3001
    open: true,
  },
  preview: {
    port: 3000,
    host: true,
    strictPort: true,
  },
})
