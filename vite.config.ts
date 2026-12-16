import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// This beta runs without embedding a provider credential in the browser bundle.
export default defineConfig({
  plugins: [react()],
  define: { 'process.env.API_KEY': JSON.stringify('') },
})
