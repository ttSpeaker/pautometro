/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{astro,html,js,jsx,md,mdx,svelte,ts,tsx,vue}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        political: '#111827',
        state_org: '#059669',
        media: '#D97706',
        unverified: '#DC2626',
        neutral: '#6B7280',
      }
    },
  },
  plugins: [],
}
