// PostCSS config: Tailwind v4 ships as a PostCSS plugin. That is the whole
// build pipeline for CSS in this app; there is no tailwind.config.js because
// v4 is configured in CSS (see app/globals.css).
const config = {
  plugins: { "@tailwindcss/postcss": {} },
};

export default config;
