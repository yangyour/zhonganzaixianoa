/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          'Figtree',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'sans-serif',
        ],
        mono: [
          'ui-monospace',
          '"SF Mono"',
          'Monaco',
          'Consolas',
          '"Liberation Mono"',
          'monospace',
        ],
      },
      colors: {
        brand: {
          50: '#EEF3FF',
          100: '#E0E9FF',
          200: '#C7D8FE',
          300: '#9BB8FD',
          400: '#5B87F6',
          500: '#2356D8',
          600: '#2356D8',
          700: '#1B44B0',
          800: '#173891',
          900: '#122B6E',
        },
        platinum: {
          50: '#F7F9FC',
          100: '#F3F6FA',
          200: '#E8EDF5',
          300: '#E2E8F0',
          400: '#CBD5E1',
        },
      },
      boxShadow: {
        xs: '0 1px 2px 0 rgba(15, 23, 42, 0.05)',
        'ax-low': '0 1px 2px rgba(15, 23, 42, 0.05), 0 1px 4px rgba(35, 86, 216, 0.05)',
        'ax-med': '0 4px 12px rgba(15, 23, 42, 0.07), 0 2px 4px rgba(35, 86, 216, 0.04)',
        'ax-high': '0 14px 36px rgba(15, 23, 42, 0.14), 0 4px 12px rgba(15, 23, 42, 0.06)',
        card: '0 1px 3px rgba(15, 23, 42, 0.04), 0 1px 2px rgba(15, 23, 42, 0.02)',
        'card-hover': '0 6px 18px rgba(15, 23, 42, 0.07), 0 2px 6px rgba(35, 86, 216, 0.06)',
        popover: '0 14px 36px rgba(15, 23, 42, 0.14), 0 4px 12px rgba(15, 23, 42, 0.06)',
        drawer: '-12px 0 36px rgba(15, 23, 42, 0.12)',
      },
    },
  },
  plugins: [],
};
