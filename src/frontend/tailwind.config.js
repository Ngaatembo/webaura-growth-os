/** @type {import('tailwindcss').Config} */
export default {
  // Built from variables in the pages, so Tailwind cannot find them by itself.
  safelist: ['primary', 'secondary', 'success', 'warning'].flatMap((c) => [`bg-${c}/10`, `text-${c}`, `bg-${c}-500`]),
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: '#2563eb',
          50: '#eff6ff',
          500: '#3b82f6',
          600: '#2563eb',
          700: '#1d4ed8',
          900: '#1e3a8a',
        },
        secondary: {
          DEFAULT: '#6366f1',
          500: '#6366f1',
          600: '#5b21b6',
          700: '#4c1d95',
        },
        success: {
          DEFAULT: '#10b981',
          500: '#10b981',
          600: '#059669',
        },
        warning: {
          DEFAULT: '#f59e0b',
          500: '#f59e0b',
          600: '#d97706',
        },
        danger: {
          DEFAULT: '#ef4444',
          500: '#ef4444',
          600: '#dc2626',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}