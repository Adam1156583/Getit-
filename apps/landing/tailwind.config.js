/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#F6F7F4',
        surface: '#FFFFFF',
        dark: '#111C15',
        lime: '#B8F83B',
        sage: '#8C9B84',
        border: '#E5E9E2',
        muted: '#516056',
      },
    },
  },
  plugins: [],
};
