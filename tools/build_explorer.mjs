// Keep index.html directly openable and publishable as a single file.
import fs from 'node:fs';
const page = new URL('../index.html', import.meta.url);
let html = fs.readFileSync(page, 'utf8');
const css = fs.readFileSync(new URL('./explorer.css', import.meta.url), 'utf8');
const js = fs.readFileSync(new URL('./explorer.js', import.meta.url), 'utf8');
if (!html.includes('id="explorer-style"') || !html.includes('/*EXPLORER-BEGIN*/')) throw new Error('Explorer markers are missing');
html = html.replace(/<style id="explorer-style">[\s\S]*?<\/style>/, () => '<style id="explorer-style">\n' + css + '\n</style>');
html = html.replace(/\/\*EXPLORER-BEGIN\*\/[\s\S]*?\/\*EXPLORER-END\*\//, () => '/*EXPLORER-BEGIN*/\n' + js + '\n/*EXPLORER-END*/');
fs.writeFileSync(page, html);
console.log('Explorer UI embedded in index.html');
