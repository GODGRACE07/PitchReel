import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const app = await readFile(path.join(root, 'src/App.tsx'), 'utf8');
const css = await readFile(path.join(root, 'src/styles.css'), 'utf8');
const worker = await readFile(path.join(root, 'cloudflare/worker.ts'), 'utf8');
assert.match(app, /data-testid="studio-shot-thumb"/, 'Studio must render individually selectable screenshot thumbnails');
assert.match(app, /screenshots\.map\(\(shot,index\)/, 'Studio must map all captured screenshots into its visual library');
assert.match(app, /getExportScreenshots\(project\)/, 'Video renderer must use the shared screenshot selection helper');
assert.match(app, /\.slice\(0,10\)/, 'Export must include up to the ten-screen capture limit');
assert.match(app, /\.\.\.shots\.map\(\(shot,i\)/, 'Each selected screenshot must become a video capture slide');
assert.match(css, /\.studio-shot-grid[\s\S]*?overflow-x:auto/, 'Mobile screenshot filmstrip must scroll horizontally');
assert.match(worker, /const MAX_SHOTS = 10;/, 'Worker screenshot capture must remain capped at ten');
assert.match(worker, /candidates\.slice\(0, 20\)/, 'Worker must inspect up to twenty source candidates');
assert.match(worker, /slice\(0, 12\)/, 'Worker feature discovery must retain its twelve-item cap');
assert.match(worker, /GITHUB_TOKEN\?: string/, 'Cloudflare Worker must declare the server-side GitHub secret');
assert.match(worker, /headers\.set\('authorization', `Bearer \$\{env\.GITHUB_TOKEN\}`\)/, 'GitHub REST API calls must use the configured bearer token');
console.log('PASS: Studio gallery source contract, ten-shot export contract, mobile filmstrip and GitHub authentication');

const base = (process.env.PITCHREEL_BASE_URL || '').replace(/\/+$/, '');
if (!base) {
  console.log('SKIP: Live browser UI checks. PITCHREEL_BASE_URL was not supplied.');
  process.exit(0);
}
const out = process.env.PITCHREEL_REPORT_DIR || path.join(root, 'test-output', 'studio-gallery-live');
await mkdir(out, { recursive: true });
const shotColors = ['#e53935','#8e24aa','#3949ab','#039be5','#00897b','#7cb342','#f9a825','#fb8c00'];
const script = ('PitchReel connects a public GitHub repository to the real live product. It inspects project evidence, identifies supported capabilities, discovers visual assets and captures genuine website screens. The product story turns those findings into an editable sequence, with clear narration explaining the problem, the solution and the experience. Builders can review each captured screenshot, choose the strongest moments and prepare a narrated demonstration. The final export combines the screenshots with the generated voice track, captions and animated transitions. The purpose is to make a real product easier to understand without inventing functionality or results. ').repeat(2).slice(0, 1500);
const project = {
  repoUrl: 'https://github.com/GODGRACE07/PitchReel', siteUrl: base, description: 'Automated eight-shot Studio acceptance fixture.',
  name: 'PitchReel Gallery QA', summary: 'A test project used to verify that every captured visual can be selected and exported.',
  problem: 'Product demonstrations need to show more than a small subset of captured screens.',
  solution: 'The Studio provides four story chapters and a complete selectable screenshot gallery.',
  audience: 'Developers and product builders', features: ['Repository analysis','Website screenshot capture','Narration','Video export'], technologies: ['Cloudflare Workers'],
  screenshots: Array.from({length:8},(_,i)=>({url:`${base}/?acceptance-shot=${i+1}`,title:`Acceptance screenshot ${i+1}`,description:`Evidence frame ${i+1} of 8`,image:`data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180"><rect width="320" height="180" fill="${shotColors[i]}"/><text x="160" y="95" text-anchor="middle" font-size="24" font-family="Arial" fill="#ffffff">SHOT ${i+1}</text></svg>`).toString('base64')}`})),
  script, createdAt: Date.now(), warnings: []
};
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  await context.addInitScript(({key,value})=>localStorage.setItem(key,JSON.stringify(value)), {key:'pitchreel.project.v2',value:project});
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror',error=>pageErrors.push(error.message));
  await page.goto(`${base}/studio?gallery_acceptance=${Date.now()}`, {waitUntil:'domcontentloaded',timeout:60000});
  await page.locator('[data-testid="studio-shot-thumb"]').first().waitFor({state:'visible',timeout:30000});
  const count = await page.locator('[data-testid="studio-shot-thumb"]').count();
  assert.equal(count,8,`Studio must show all 8 screenshots, but showed ${count}`);
  const counter = await page.locator('[data-testid="studio-shot-count"]').innerText();
  assert.match(counter,/8\s*\/\s*8/,`Studio counter should report 8 / 8: ${counter}`);
  for(let i=0;i<count;i+=1){
    const thumb=page.locator('[data-testid="studio-shot-thumb"]').nth(i);
    await thumb.scrollIntoViewIfNeeded();
    const image=thumb.locator('img');
    await image.evaluate(img=>img.decode());
    const dimensions=await image.evaluate(img=>({width:img.naturalWidth,height:img.naturalHeight}));
    assert.ok(dimensions.width>0&&dimensions.height>0,`Screenshot thumbnail ${i+1} did not load a valid image`);
  }
  await page.locator('[data-testid="studio-shot-thumb"]').nth(7).click();
  const frame = page.locator('[data-testid="studio-preview-frame"]');
  await page.waitForFunction(()=>document.querySelector('[data-testid="studio-preview-frame"]')?.getAttribute('data-selected-shot')==='8');
  assert.match(await frame.innerText(),/SHOT 08 \/ 08/,'Selecting the eighth thumbnail should preview shot 8 of 8');
  await page.screenshot({path:path.join(out,'studio-all-eight-shots.png'),fullPage:true});
  console.log('PASS: Live Demo Studio displays all 8 screenshot thumbnails and selects screenshot 8');

  await page.setViewportSize({width:390,height:844});
  const mobileWidths = await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth,filmstrip:document.querySelector('.studio-shot-grid')?.scrollWidth||0,filmstripClient:document.querySelector('.studio-shot-grid')?.clientWidth||0}));
  assert.ok(mobileWidths.document <= mobileWidths.viewport + 1,`Mobile page overflows horizontally: ${JSON.stringify(mobileWidths)}`);
  assert.ok(mobileWidths.filmstrip >= mobileWidths.filmstripClient, 'Mobile filmstrip should expose horizontally scrollable screenshots');
  await page.screenshot({path:path.join(out,'studio-eight-shots-mobile.png'),fullPage:true});
  console.log('PASS: Mobile Studio keeps all screenshot cards inside a horizontal scrollable gallery');

  await page.setViewportSize({width:1440,height:1000});
  await page.goto(`${base}/export?gallery_acceptance=${Date.now()}`,{waitUntil:'domcontentloaded',timeout:60000});
  const exportCount = page.locator('[data-testid="export-screenshot-count"]');
  await exportCount.waitFor({state:'visible',timeout:30000});
  assert.equal(await exportCount.getAttribute('data-count'),'8','Export UI must expose all 8 captured screenshots');
  console.log('PASS: Export screen reports all 8 captured screenshots');

  if (process.env.PITCHREEL_RUN_MEDIA === '1') {
    await page.selectOption('#format','webm');
    const voiceSelect = page.locator('#voice');
    await page.waitForFunction(()=>{const element=document.querySelector('#voice');return !!element && element.querySelectorAll('option').length>1;},null,{timeout:30000});
    const voiceOptions = await voiceSelect.locator('option').count();
    assert.ok(voiceOptions>1,'Speechify voice catalogue must load before TTS acceptance.');
    const generate = page.getByRole('button',{name:/Generate AI narration/i});
    await generate.waitFor({state:'visible',timeout:20000});
    await generate.click();
    await page.locator('.warning-note').filter({hasText:/Narration generated/i}).waitFor({state:'visible',timeout:150000});
    console.log('PASS: Real Speechify narration generated (one daily narration allowance used)');
    const render = page.getByRole('button',{name:/Render finished demo/i});
    await render.click();
    await page.getByRole('link',{name:/Download your WEBM video/i}).waitFor({state:'visible',timeout:360000});
    const [download] = await Promise.all([
      page.waitForEvent('download',{timeout:30000}),
      page.getByRole('link',{name:/Download your WEBM video/i}).click()
    ]);
    const videoPath=path.join(out,'PitchReel-eight-screenshot-acceptance.webm');
    await download.saveAs(videoPath);
    const {statSync}=await import('node:fs');
    assert.ok(statSync(videoPath).size>100000,'Rendered video file is unexpectedly small.');
    await writeFile(path.join(out,'video-artifact.json'),JSON.stringify({file:videoPath,bytes:statSync(videoPath).size,format:'webm',screenshots:8},null,2));
    console.log(`PASS: Real narrated eight-screenshot WebM downloaded (${statSync(videoPath).size} bytes)`);
    if (process.env.FFPROBE_PATH) {
      const {spawnSync}=await import('node:child_process');
      const probe=spawnSync(process.env.FFPROBE_PATH,['-v','error','-show_entries','stream=codec_type,codec_name,width,height:format=duration','-of','json',videoPath],{encoding:'utf8'});
      assert.equal(probe.status,0,`ffprobe failed: ${probe.stderr}`);
      const info=JSON.parse(probe.stdout);const streams=info.streams||[];
      assert.ok(streams.some(item=>item.codec_type==='video'),'Rendered video has no video stream');
      assert.ok(streams.some(item=>item.codec_type==='audio'),'Rendered video has no audio stream');
      const video=streams.find(item=>item.codec_type==='video');
      assert.equal(video.width,1280);assert.equal(video.height,720);
      await writeFile(path.join(out,'ffprobe.json'),JSON.stringify(info,null,2));
      console.log('PASS: FFprobe confirms 1280x720 video and embedded audio streams');
      const ffmpegPath=process.env.FFMPEG_PATH;
      const duration=Number(info.format?.duration||0);
      if(ffmpegPath && duration>0){
        const totalWeight=151;
        for(let i=0;i<8;i+=1){
          const at=duration*(30+i*13+6.5)/totalWeight;
          const sample=spawnSync(ffmpegPath,['-hide_banner','-loglevel','error','-ss',String(at),'-i',videoPath,'-vf','crop=2:2:900:360,scale=1:1:flags=area,format=rgb24','-frames:v','1','-f','rawvideo','pipe:1'],{encoding:null,maxBuffer:4096});
          assert.equal(sample.status,0,`Could not sample screenshot scene ${i+1}: ${sample.stderr?.toString()||''}`);
          assert.ok(sample.stdout?.length>=3,`No decoded pixel for screenshot scene ${i+1}`);
          const pixel=[sample.stdout[0],sample.stdout[1],sample.stdout[2]];
          const hex=shotColors[i].slice(1);
          const expected=[0,2,4].map(offset=>parseInt(hex.slice(offset,offset+2),16));
          const distance=Math.abs(pixel[0]-expected[0])+Math.abs(pixel[1]-expected[1])+Math.abs(pixel[2]-expected[2]);
          assert.ok(distance<190,`Video did not show expected screenshot ${i+1}; sample RGB=${pixel}, expected=${expected}`);
        }
        console.log('PASS: FFmpeg sampled the finished video and verified all eight distinct screenshot scenes');
      }
    }
  } else {
    console.log('SKIP: Real Speechify + full video render. It requires explicit -RunLiveTtsVideo authorisation.');
  }
  assert.equal(pageErrors.length,0,`Browser runtime errors: ${pageErrors.join(' | ')}`);
  await writeFile(path.join(out,'studio-gallery-browser-result.json'),JSON.stringify({ok:true,screenshots:count,mobile:mobileWidths,exportCount:8,pageErrors},null,2));
} finally { await browser.close(); }