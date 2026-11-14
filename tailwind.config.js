/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        slate: {
          150: '#eaeff5',
          250: '#d6dfe9',
          350: '#b0becf',
          450: '#7b8ba1',
          650: '#3c4a5e',
          750: '#273447',
          850: '#162032',
        },
        neutral: {
          350: '#b8b8b8',
          450: '#8a8a8a',
          750: '#333333',
          850: '#1f1f1f',
        },
        indigo: {
          450: '#727cf5',
          650: '#4942dc',
        },
      },
      backdropBlur: {
        xs: '2px',
      },
      boxShadow: {
        xs: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
      },
    },
  },
  plugins: [],
}
