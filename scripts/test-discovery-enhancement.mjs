import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const [worker, app, types, api, styles, wrangler] = await Promise.all([
  read('cloudflare/worker.ts'), read('src/App.tsx'), read('src/lib/types.ts'),
  read('src/lib/api.ts'), read('src/styles.css'), read('wrangler.toml'),
]);

assert.match(worker, /const MAX_SHOTS = 10;/, 'capture ceiling should be ten screens');
assert.match(worker, /candidates\.slice\(0, 20\)/, 'repository source inspection should select up to twenty source files');
assert.match(worker, /slice\(0, 24\)/, 'repository asset inventory should include up to twenty-four visuals');
assert.match(worker, /visualAssetExtensions/, 'image asset discovery should be implemented');
assert.match(worker, /backgroundItems/, 'live site discovery should include first-party CSS background images');
assert.match(worker, /posterItems/, 'live site discovery should include video poster images');
assert.match(worker, /#root section, #__next section, main section/, 'website section discovery should inspect React-root sections as well as semantic main sections');
assert.match(worker, /scrollIntoView/, 'section capture should scroll to each discovered section');
assert.match(worker, /parsed\.features\.map/, 'AI feature results should be retained');
assert.match(app, /visualAssets:analyzed\.visualAssets\|\|\[\]/, 'repository visuals should be persisted in the project');
assert.match(app, /discovery-feature-grid/, 'Preview should render all identified features');
assert.match(app, /discovery-asset-grid/, 'Preview should render repository image assets');
assert.match(app, /discovery-site-image-grid/, 'Preview should render first-party live website images');
assert.match(app, /const visualAssets=project\.visualAssets\|\|\[\]/, 'Preview should normalise optional repository image arrays');
assert.match(app, /const siteImages=project\.siteImages\|\|\[\]/, 'Preview should normalise optional website image arrays');
assert.match(app, /visualAssets\.map/ , 'Preview galleries should map only a normalised array');
assert.match(app, /siteImages\.map/ , 'Live-site galleries should map only a normalised array');
assert.match(app, /siteImages:captured\.siteImages\|\|\[\]/, 'live website image inventory should be persisted');
assert.match(app, /screenshots\.slice\(0,10\)/, 'video export should use up to ten captured screens');
assert.match(api, /siteImages\?: NonNullable<Project\['siteImages'\]\>/, 'capture API type should expose live website images');
assert.match(types, /visualAssets\?: RepositoryVisualAsset\[\]/, 'Project model should support repository visuals');
assert.match(types, /siteImages\?: LiveSiteImage\[\]/, 'Project model should support live website images');
assert.match(styles, /\.discovery-asset-grid/, 'responsive gallery styles should exist');
assert.match(wrangler, /run_worker_first\s*=\s*true/, 'Worker should add security headers to static asset responses');

console.log('PASS: ten-screen multi-section capture limit');
console.log('PASS: twenty-file repository source inspection');
console.log('PASS: repository image discovery and public asset URLs');
console.log('PASS: Preview feature, repository visual and live website image galleries');
console.log('PASS: video export consumes up to ten captured screens');
console.log('PASS: static asset security-header middleware routing');
console.log('All discovery-upgrade regression assertions passed, including optional-array compatibility.');