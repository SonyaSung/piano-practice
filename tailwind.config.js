export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: { virtuoso: { 900: '#0f172a', 800: '#1e293b', 700: '#334155', accent: '#38bdf8', gold: '#fbbf24' } },
      animation: { 'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite' },
    },
  },
};
