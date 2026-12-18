import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const appPath = path.resolve('src/App.tsx');
const source = fs.readFileSync(appPath, 'utf8');
const checks = [
  ['encoding and placeholder sanitizer', /function sanitizeDemoCopy[\s\S]*?not clearly stated[\s\S]*?return text/s.test(source)],
  ['problem slide uses evidence-aware fallback', /eyebrow:firstUsefulCopy\(project\.problem\)[\s\S]*?PROJECT CONTEXT/.test(source)],
  ['solution slide uses useful verified copy', /firstUsefulCopy\(project\.solution,project\.summary/.test(source)],
  ['capture overlay label is suppressed', /if\(slide\.kind!==['"]capture['"]\)ctx\.fillText\(slide\.eyebrow\.toUpperCase\(\),78,185\);/.test(source)],
  ['screenshots use contain-fit rather than cover cropping', /const fitScale=Math\.min\(boxW\/image\.width,boxH\/image\.height\)/.test(source) && !/const fitScale=isCapture\?Math\.max/.test(source)],
  ['capture letterbox background is present or safely optional with contain-fit', /ctx\.fillStyle=slide\.kind===['"]capture['"]\?'#f5f7fb'/.test(source) || /const fitScale=Math\.min\(boxW\/image\.width,boxH\/image\.height\)/.test(source)],
  ['sentence-aware captions are generated', /function buildCaptionChunks\(/.test(source) && /const captionChunks=buildCaptionChunks\(captionSource\)/.test(source)],
  ['two-line caption renderer is used', /function drawCaption\(/.test(source) && /drawCaption\(ctx,caption\);/.test(source)],
  ['dedicated caption band is below the capture frame', /roundedRect\(ctx,105,640,1070,50,16\)/.test(source) && /boxH=slide\.kind===['"]capture['"]\?548/.test(source)],
];
let failed = 0;
for (const [name, pass] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name}`);
  if (!pass) failed++;
}
if (failed) {
  console.error(`Visual QA static regression: ${failed} check(s) failed.`);
  process.exitCode = 1;
} else {
  console.log('All visual QA source regression checks passed.');
}