import fs from 'fs';
let css = fs.readFileSync('src/index.css', 'utf8');
css = css.replace(/@theme \{.*?\}/s, '');

css += `
@theme {
  --font-sans: "Inter", ui-sans-serif, system-ui, sans-serif;
  --font-display: "Space Grotesk", sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, monospace;
  
  --color-white: var(--tw-color-white);
  --color-slate-900: var(--tw-color-slate-900);
  --color-slate-50: #FFFFFF;
  --color-slate-950: #121212;
  --color-slate-500: #666666;
  --color-slate-400: #B0B0B0;
  --color-slate-200: #E5E5E5;
  --color-slate-800: #333333;
  --color-indigo-600: #5B3DF5;
  --color-indigo-500: #5B3DF5;
  --color-indigo-400: #5B3DF5;
}

:root {
  --tw-color-white: #F8F9FA;
  --tw-color-slate-900: #111111;
}
.dark {
  --tw-color-white: #FFFFFF;
  --tw-color-slate-900: #1E1E1E;
}
`;
fs.writeFileSync('src/index.css', css);
