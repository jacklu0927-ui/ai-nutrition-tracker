import { defineConfig } from '@playwright/test'
const externalPreview = process.env.PW_BASE_URL
const testPreview = 'http://127.0.0.1:4180/nutrition/'
export default defineConfig({
  testDir: './tests/e2e',
  workers: 2,
  timeout: 45000,
  use: {baseURL:externalPreview ?? testPreview,channel:process.env.PW_CHANNEL || undefined, trace:'retain-on-failure'},
  webServer: externalPreview ? undefined : {
    command:'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4180 --strictPort --base /nutrition/',
    url:testPreview,reuseExistingServer:false,
  },
})
