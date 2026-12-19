import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // 로컬 화면에서도 배포된 접속 서버를 그대로 사용
    proxy: { '/api': { target: 'https://rhythm-game-client.vercel.app', changeOrigin: true } },
  },
})
