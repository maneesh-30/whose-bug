// Makes a copy of the page that needs no server and no keys, in docs/, for GitHub Pages. It plays recorded examples, says so, and lists what is open on seven status pages.
import fs from 'node:fs';
const from = new URL('./public/', import.meta.url), to = new URL('./docs/', import.meta.url), REPO = 'https://github.com/maneesh-30/whose-bug';
export const page = (html) => html.replace('<html lang="en">', '<html lang="en" data-alone>').replace(/(href|src)="\/(style\.css|app\.js|mark\.svg)"/g, '$1="$2"').replace('class="brand" href="/"', 'class="brand" href="./"')
  .replaceAll('<a href="/auth/login">Sign in with GitHub</a> to check your own app.', `<a href="https://whose-bug.onrender.com">Sign in on the live site</a> to check your own app.`)
  .replace('<a class="button primary" href="/auth/login">Sign in with GitHub</a>', '').replace('<a class="button" href="/auth/access">Choose what to share</a>', '')
  .replace('<button id="see-example">See a recorded example</button>', `<button id="see-example" class="primary">See it find the cause</button><a class="button" href="https://whose-bug.onrender.com">Check your own app</a><a class="button" href="https://youtu.be/AaN7oyiymIc">Watch the video</a><a class="button" href="${REPO}">See it on GitHub</a>`)
  .replace('You choose which repositories to share. Access is read only, and your code isn\'t stored or sent to other services.', 'The examples are recordings of real checks on small sample apps. To check your own app, sign in with GitHub on the live site, or add it to Claude Code.');
if (process.argv[1]?.endsWith('site.mjs')) {
  fs.mkdirSync(to, { recursive: true }); for (const f of ['style.css', 'app.js', 'mark.svg', 'example.json']) fs.copyFileSync(new URL(f, from), new URL(f, to));
  fs.writeFileSync(new URL('index.html', to), page(fs.readFileSync(new URL('index.html', from), 'utf8'))); fs.writeFileSync(new URL('.nojekyll', to), '');
  console.log('docs/ is ready');
}
