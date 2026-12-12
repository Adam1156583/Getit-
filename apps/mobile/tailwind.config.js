/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./app/**/*.{js,jsx,ts,tsx}', './src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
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
