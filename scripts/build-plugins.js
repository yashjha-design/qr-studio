#!/usr/bin/env node
// Builds plugins/figma/ui.html: the web app as one file, with CSS, fonts and scripts inlined
// (Figma loads the panel as a single HTML string). Run: node scripts/build-plugins.js
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const appDir = path.join(root, 'app');
let html = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');

const inlineScript = (src) => fs.readFileSync(path.join(appDir, src), 'utf8').replace(/<\/script/gi, '<\\/script');

html = html.replace(/<link rel="stylesheet" href="([^"]+)">/, (_, href) => {
  let css = fs.readFileSync(path.join(appDir, href), 'utf8');
  css = css.replace(/url\("(fonts\/[^"]+\.woff2)"\)/g, (m, f) =>
    'url("data:font/woff2;base64,' + fs.readFileSync(path.join(appDir, f)).toString('base64') + '")');
  return '<style>\n' + css + '\n</style>';
});

let first = true;
html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, src) => {
  const pre = first ? '<script>window.QR_HOST = "figma";</script>\n' : '';
  first = false;
  return pre + '<script>\n' + inlineScript(src) + '\n</script>';
});

const out = path.join(root, 'plugins', 'figma', 'ui.html');
fs.writeFileSync(out, html);
console.log('Wrote ' + path.relative(root, out) + ' (' + Math.round(fs.statSync(out).size / 1024) + ' KB)');
