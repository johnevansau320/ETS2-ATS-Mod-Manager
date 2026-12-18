// Builds the portable app in dist/. The skip list lives here rather than in package.json because the
// Windows command shell strips "^" from npm script arguments, which turned "^/dist" into "/dist" and
// dropped every library's own dist folder from the app.
import { packager } from '@electron/packager';

const ignore = [/^\/dist($|\/)/, /^\/release($|\/)/, /^\/scripts($|\/)/, /^\/tests($|\/)/, /^\/docs\/superpowers($|\/)/,
  /^\/Start Mod Manager\.bat$/, /^\/build\/icon-source\.webp$/];

const paths = await packager({
  dir: '.', name: 'Truck Mod Manager', platform: 'win32', arch: 'x64', out: 'dist',
  overwrite: true, prune: true, icon: 'build/icon.ico', ignore,
});
console.log('Wrote', paths.join(', '));
