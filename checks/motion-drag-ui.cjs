"use strict";
// Exercise the editor against a new, isolated office. Never connect to live data.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {spawn} = require("node:child_process");
const root = path.resolve(__dirname, "..");
const output = path.join(root, "verification");
const work = path.resolve(root, "../../work");
fs.mkdirSync(work, {recursive: true});
fs.mkdirSync(output, {recursive: true});
const scratch = fs.mkdtempSync(path.join(work, "motion-drag-"));
const {issueSetupToken, readTestState} = require("./setup-fixture.cjs");
const setupToken = issueSetupToken(scratch);
const runtime = "C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1205-1369-0_26.1205.1369.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright";
let playwright;
try { playwright = require(process.env.PLAYWRIGHT_MODULE || "playwright"); }
catch (error) { if (process.env.PLAYWRIGHT_MODULE) throw error; playwright = require(runtime); }
const report = {synthetic: true, checks: [], pageErrors: [], screenshots: [], startedAt: new Date().toISOString()};
let server, browser, page, base, log = "";
const password = "Motion-Drag-Synthetic_123!";
const preview = '[data-motion-live-preview]';
const node = key => `${preview} [data-motion-key="${key}"]`;
const field = (axis, key) => `#editor [name="motion${axis}_${key}"]`;
const number = value => Number(String(value).replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 1632)));
const savedMotion = () => readTestState(scratch).office.loginMotion;
function webmFixture(chunks) {
  const size = length => {for(let n=1;n<=4;n++)if(length < 2 ** (7*n)-1){const value=Buffer.alloc(n);let remaining=length;for(let i=n-1;i>=0;i--){value[i]=remaining%256;remaining=Math.floor(remaining/256);}value[0]|=1<<(8-n);return value;}throw Error("Fixture too large");};
  const uint = value => {let hex=value.toString(16);if(hex.length%2)hex="0"+hex;return Buffer.from(hex,"hex");};
  const element=(id,payload)=>Buffer.concat([Buffer.from(id,"hex"),size(payload.length),payload]);
  const u=(id,value)=>element(id,uint(value)),s=(id,value)=>element(id,Buffer.from(value));
  const header=element("1a45dfa3",Buffer.concat([u("4286",1),u("42f7",1),u("42f2",4),u("42f3",8),s("4282","webm"),u("4287",2),u("4285",2)]));
  const info=element("1549a966",Buffer.concat([u("2ad7b1",1000000),s("4d80","Synthetic test"),s("5741","Synthetic test")]));
  const track=element("1654ae6b",element("ae",Buffer.concat([u("d7",1),u("73c5",1),u("83",1),s("86","V_VP8"),element("e0",Buffer.concat([u("b0",80),u("ba",54)]))])));
  const blocks=chunks.map(chunk=>{const header=Buffer.alloc(4);header[0]=0x81;header.writeInt16BE(chunk.timestamp/1000,1);header[3]=chunk.key?0x80:0;return element("a3",Buffer.concat([header,Buffer.from(chunk.bytes)]));});
  const cluster=element("1f43b675",Buffer.concat([u("e7",0),...blocks]));
  return Buffer.concat([header,element("18538067",Buffer.concat([info,track,cluster]))]);
}
async function check(name, run) {
  const details = await run();
  report.checks.push({name, passed: true, ...(details || {})});
  console.log("PASS " + name);
}
async function xy(key) {
  return {x: number(await page.locator(field("X", key)).inputValue()), y: number(await page.locator(field("Y", key)).inputValue())};
}
async function setXY(key, x, y) {
  await page.locator(field("X", key)).fill(String(x));
  await page.locator(field("Y", key)).fill(String(y));
}
async function showPreview() {
  await page.locator(preview).scrollIntoViewIfNeeded();
  await page.locator(node("headline")).waitFor({state: "visible"});
}
async function openEditor(lang) {
  await page.selectOption("#languageSelect", lang);
  await page.evaluate(() => AO.navigate("settings"));
  await page.locator('[data-action="settings-tab"][data-id="appearance"]').click();
  await page.locator('[data-action="edit-login-motion"]').click();
  await page.locator(`${preview} [data-motion-draggable]`).first().waitFor({state: "attached"});
  await page.evaluate(() => document.fonts.ready);
  await showPreview();
}
async function drag(key, deltaX, deltaY, position = {x: .5, y: .5}) {
  await showPreview();
  const bounds = await page.locator(node(key)).boundingBox();
  assert.ok(bounds && bounds.width > 0 && bounds.height > 0, key + " is visible");
  const start = {x: bounds.x + bounds.width * position.x, y: bounds.y + bounds.height * position.y};
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + deltaX, start.y + deltaY, {steps: 8});
  await page.mouse.up();
  return {before: bounds, after: await page.locator(node(key)).boundingBox()};
}
async function assertInside(key, parent = ".motion-overlay") {
  const box = await page.locator(node(key)).boundingBox();
  const frame = await page.locator(`${preview} ${parent}`).boundingBox();
  assert.ok(box && frame, key + " and its frame exist");
  const allowance = 1.5;
  assert.ok(box.x >= frame.x - allowance && box.y >= frame.y - allowance && box.x + box.width <= frame.x + frame.width + allowance && box.y + box.height <= frame.y + frame.height + allowance, JSON.stringify({key, box, frame}));
}
(async () => {
  try {
    server = spawn(process.execPath, [path.join(root, "server.cjs")], {cwd: root, env: {...process.env, PORT: "0", ARCHOFFICE_DATA_DIR: scratch}, windowsHide: true, stdio: ["ignore", "pipe", "pipe"]});
    base = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("Synthetic server startup timed out: " + log)), 15000);
      server.stderr.on("data", data => log += data);
      server.stdout.on("data", data => {
        log += data;
        for (const line of log.split(/\r?\n/)) {
          try { const info = JSON.parse(line); if (info.url) {clearTimeout(timer); resolve(info.url);} }
          catch {}
        }
      });
      server.once("error", error => {clearTimeout(timer); reject(error);});
      server.once("exit", code => {clearTimeout(timer); reject(Error("Synthetic server exited " + code + ": " + log));});
    });
    browser = await playwright.chromium.launch({headless: true, ...(process.env.BROWSER_EXECUTABLE || fs.existsSync("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe") ? {executablePath: process.env.BROWSER_EXECUTABLE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"} : {}), args: ["--no-first-run", "--disable-background-networking"]});
    page = await browser.newPage({viewport: {width: 1290, height: 1000}, reducedMotion: "reduce"});
    page.setDefaultTimeout(12000);
    page.on("pageerror", error => report.pageErrors.push(error.message));
    await page.goto(base);
    await page.locator("#authForm").waitFor();
    for (const [key, value] of Object.entries({officeName: "دفتر آزمون جابه‌جایی متن", name: "مدیر آزمایشی", token: setupToken, login: "motiondragowner", password})) await page.locator(`#authForm [name="${key}"]`).fill(value);
    await page.locator('#authForm [type="submit"]').click();
    await page.waitForFunction(() => !!AO.user && !document.getElementById("appShell").hidden);
    const initial = savedMotion();
    const lastPositions = {};
    for (const lang of ["fa", "en"]) {
      await openEditor(lang);
      await check(lang + ": mouse dragging updates X/Y immediately without persisting", async () => {
        await page.locator('[name="motionCopy_fa_headline"]').fill("آزمون متن");
        await page.locator('[name="motionCopy_en_headline"]').fill("Drag test");
        await page.locator('[name="motionSize_headline"]').fill("32");
        await setXY("headline", 55, 35);
        await showPreview();
        const before = await xy("headline");
        const frame = await page.locator(`${preview} .motion-overlay`).boundingBox();
        const movement = await drag("headline", -frame.width * .15, frame.height * .10);
        const after = await xy("headline");
        assert.ok(Math.abs(after.x - (before.x - 15)) <= 1, JSON.stringify({before, after}));
        assert.ok(Math.abs(after.y - (before.y + 10)) <= 1, JSON.stringify({before, after}));
        assert.ok(Math.abs(movement.after.x - movement.before.x + frame.width * .15) <= frame.width * .02);
        assert.ok(Math.abs(movement.after.y - movement.before.y - frame.height * .10) <= frame.height * .02);
        assert.deepEqual(savedMotion(), lang === "fa" ? initial : lastPositions.savedMotion);
        const raw = await page.locator(field("X", "headline")).inputValue();
        assert.ok(lang === "fa" ? /[۰-۹]/.test(raw) : /^[0-9]+$/.test(raw), raw);
        return {before, after};
      });
      await check(lang + ": manual fields, selection and keyboard arrows stay in sync", async () => {
        await setXY("headline", 40, 35);
        await showPreview();
        const frame = await page.locator(`${preview} .motion-overlay`).boundingBox();
        const box = await page.locator(node("headline")).boundingBox();
        assert.ok(Math.abs((box.x + box.width / 2 - frame.x) / frame.width * 100 - 40) < 1);
        await page.locator(node("headline")).focus();
        await page.keyboard.press("ArrowRight");
        assert.equal((await xy("headline")).x, 41);
        await page.keyboard.press("Shift+ArrowDown");
        assert.equal((await xy("headline")).y, 45);
        assert.equal(await page.locator(`${node("headline")}.is-motion-selected`).count(), 1);
        assert.equal(await page.locator("#editor").evaluate(el => el.open), true);
      });
      await check(lang + ": Escape cancels the active drag without closing the editor", async () => {
        await showPreview();
        const before = await xy("headline");
        const box = await page.locator(node("headline")).boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2 - 25, {steps: 4});
        assert.notDeepEqual(await xy("headline"), before);
        await page.keyboard.press("Escape");
        await page.mouse.up();
        assert.deepEqual(await xy("headline"), before);
        assert.equal(await page.locator("#editor").evaluate(el => el.open), true);
      });
      await check(lang + ": captions cannot be dragged outside the artwork", async () => {
        const frame = await page.locator(`${preview} .motion-overlay`).boundingBox();
        await drag("headline", -frame.width * 2, -frame.height * 2);
        await assertInside("headline");
        await drag("headline", frame.width * 2, frame.height * 2);
        await assertInside("headline");
        const value = await xy("headline");
        assert.ok(Number.isInteger(value.x) && value.x >= 0 && value.x <= 100);
        assert.ok(Number.isInteger(value.y) && value.y >= 0 && value.y <= 100);
        await setXY("headline", 42, 37);
      });
      await check(lang + ": process group and its individual steps can move", async () => {
        await showPreview();
        const before = await xy("process"), stepBefore = await xy("stepPlan");
        const frame = await page.locator(`${preview} .motion-overlay`).boundingBox();
        const childBefore = await page.locator(node("stepPlan")).boundingBox();
        await drag("process", frame.width * .03, -frame.height * .08, {x: .5, y: .05});
        const after = await xy("process"), childAfter = await page.locator(node("stepPlan")).boundingBox();
        assert.ok(Math.abs(after.x - before.x - 3) <= 1 && Math.abs(after.y - before.y + 8) <= 1, JSON.stringify({before, after}));
        assert.deepEqual(await xy("stepPlan"), stepBefore);
        assert.ok(childAfter.y < childBefore.y - frame.height * .05);
        const group = await page.locator(node("process")).boundingBox();
        await drag("stepPlan", group.width * .06, 0);
        const stepAfter = await xy("stepPlan");
        assert.ok(stepAfter.x > stepBefore.x, JSON.stringify({stepBefore, stepAfter}));
        await assertInside("stepPlan", '[data-motion-key="process"]');
      });
      await check(lang + ": hidden captions stay hidden and the artwork is not draggable", async () => {
        await page.locator('[name="motionVisible_tagline"]').uncheck();
        assert.equal(await page.locator(node("tagline")).isVisible(), false);
        const count = await page.locator(`${preview} [data-motion-draggable]`).count();
        assert.ok(count >= 9);
        assert.equal(await page.locator(`${preview} .motion-canvas [data-motion-draggable]`).count(), 0);
        await page.locator('[name="motionVisible_tagline"]').check();
      });
      await check(lang + ": Apply saves coordinates and keeps the editor open", async () => {
        lastPositions[lang] = await xy("headline");
        const response = page.waitForResponse(res => res.url() === base + "/api/office" && res.request().method() === "PATCH");
        await page.locator('[data-dialog-apply]').click();
        assert.equal((await response).status(), 200);
        await page.waitForFunction(() => !document.querySelector('[data-dialog-apply]').disabled);
        assert.equal(await page.locator("#editor").evaluate(el => el.open), true);
        assert.deepEqual(savedMotion().layout.headline, {visible: true, ...lastPositions[lang]});
        lastPositions.savedMotion = savedMotion();
        await showPreview();
        const image = "motion-drag-" + lang + ".png";
        await page.locator(preview).screenshot({path: path.join(output, image)});
        report.screenshots.push(image);
        await page.evaluate(() => document.getElementById("editor").close());
        await openEditor(lang);
        assert.deepEqual(await xy("headline"), lastPositions[lang]);
      });
      await check(lang + ": resized previews preserve percentage coordinates and contain captions", async () => {
        const coords = await xy("headline");
        for (const [width, height] of [[1920, 1080], [1024, 900], [768, 1024], [390, 844]]) {
          await page.setViewportSize({width, height});
          await showPreview();
          await assertInside("headline");
          assert.deepEqual(await xy("headline"), coords);
          const layout = await page.locator("#editor").evaluate(el => ({scroll: el.scrollWidth - el.clientWidth, form: el.querySelector("form").scrollWidth - el.querySelector("form").clientWidth}));
          assert.ok(layout.scroll <= 1 && layout.form <= 1, JSON.stringify({width, layout}));
        }
        await page.setViewportSize({width: 1290, height: 1000});
      });
      await page.evaluate(() => document.getElementById("editor").close());
    }
    await check("Live construction animation keeps playing when the dashboard preview is resized", async () => {
      await page.emulateMedia({reducedMotion:"no-preference"});
      await openEditor("en");
      for(const width of [390,1290]){
        await page.setViewportSize({width,height:1000});await showPreview();
        assert.equal(await page.locator(`${preview} .construction-scene`).count(),1);
        const before=await page.locator(`${preview} progress`).evaluate(el=>el.value);
        await page.waitForFunction(before=>document.querySelector('[data-motion-live-preview] progress')?.value>before,before);
        await assertInside("headline");
      }
      await page.evaluate(()=>document.getElementById("editor").close());
      await page.emulateMedia({reducedMotion:"reduce"});
    });
    await check("Image and WebM previews retain movable captions, and saved video reloads from the office", async () => {
      await openEditor("en");
      const mediaPage = await browser.newPage();
      let media;
      try {
        await mediaPage.goto(base);
        media = await mediaPage.evaluate(async () => {
          const canvas = document.createElement("canvas"); canvas.width = 80; canvas.height = 54;
          const ctx = canvas.getContext("2d");ctx.fillStyle = "#2c8170";ctx.fillRect(0, 0, 80, 54);
          const png = canvas.toDataURL("image/png").split(",")[1];
          const chunks=[],encoder=new VideoEncoder({output:chunk=>{const bytes=new Uint8Array(chunk.byteLength);chunk.copyTo(bytes);chunks.push({bytes:[...bytes],timestamp:chunk.timestamp,key:chunk.type==="key"});},error:error=>{throw error;}});
          encoder.configure({codec:"vp8",width:80,height:54,bitrate:100000,framerate:5,hardwareAcceleration:"prefer-software"});
          for(let i=0;i<5;i++){ctx.fillStyle=i%2?"#3983b4":"#2c8170";ctx.fillRect(0,0,80,54);ctx.fillStyle="#fff";ctx.fillRect(i*12,10,16,30);const frame=new VideoFrame(canvas,{timestamp:i*200000,duration:200000});encoder.encode(frame,{keyFrame:true});frame.close();}
          await encoder.flush();encoder.close();
          return {png, chunks};
        });
      } finally { await mediaPage.close(); }
      await page.evaluate(() => {
        window.motionMediaViolations = [];
        document.addEventListener("securitypolicyviolation", event => {if(event.effectiveDirective === "media-src") window.motionMediaViolations.push(event.blockedURI);});
      });
      const unchanged = savedMotion();
      await page.locator('[name="motionAsset"]').setInputFiles({name: "synthetic-art.png", mimeType: "image/png", buffer: Buffer.from(media.png, "base64")});
      await page.waitForFunction(() => {const img=document.querySelector('[data-motion-live-preview] img.motion-media');return img?.complete && img.naturalWidth > 0;});
      await showPreview();
      const initial = await xy("headline");
      await drag("headline", 24, 12);
      assert.notDeepEqual(await xy("headline"), initial);
      assert.deepEqual(savedMotion(), unchanged);
      assert.equal(await page.locator(`${preview} .motion-media`).getAttribute("data-motion-draggable"), null);
      await page.locator(preview).screenshot({path: path.join(output, "motion-drag-image.png")});report.screenshots.push("motion-drag-image.png");
      const videoBytes=webmFixture(media.chunks);
      await page.locator('[name="motionAsset"]').setInputFiles({name: "synthetic-motion.webm", mimeType: "video/webm", buffer: videoBytes});
      await page.waitForFunction(() => {const video=document.querySelector('[data-motion-live-preview] video.motion-media');return video?.src.startsWith("blob:") && video.readyState >= 1 && video.videoWidth > 0;});
      assert.equal(await page.locator(`${preview} .motion-media`).getAttribute("data-motion-draggable"), null);
      assert.deepEqual(await page.evaluate(() => window.motionMediaViolations), []);
      await showPreview();
      const videoBefore = await xy("headline");
      await drag("headline", -24, -12);
      assert.notDeepEqual(await xy("headline"), videoBefore);
      lastPositions.en = await xy("headline");
      const response = page.waitForResponse(res => res.url() === base + "/api/office" && res.request().method() === "PATCH");
      await page.locator('[data-dialog-apply]').click();assert.equal((await response).status(), 200);
      await page.waitForFunction(() => !document.querySelector('[data-dialog-apply]').disabled);
      assert.ok(savedMotion().fileId);
      assert.equal(await page.locator('[name="motionAsset"]').evaluate(el=>el.files.length),0);
      await page.waitForFunction(() => {const video=document.querySelector('[data-motion-live-preview] video.motion-media');return video?.src.includes("/api/branding/motion") && video.readyState>=1 && video.videoWidth>0;});
      const savedFileBefore=readTestState(scratch).files.find(file=>file.id===savedMotion().fileId);
      const secondResponse=page.waitForResponse(res=>res.url()===base+"/api/office"&&res.request().method()==="PATCH");
      await page.locator('[data-dialog-apply]').click();
      const repeated=await secondResponse;assert.equal(repeated.status(),200);
      assert.equal(Object.hasOwn(repeated.request().postDataJSON(),"motionAsset"),false);
      await page.waitForFunction(()=>!document.querySelector('[data-dialog-apply]').disabled);
      const savedFileAfter=readTestState(scratch).files.find(file=>file.id===savedMotion().fileId);
      assert.equal(savedFileAfter.id,savedFileBefore.id);assert.equal(savedFileAfter.version,savedFileBefore.version);
      assert.equal(await page.locator("#editor").evaluate(el=>el.open),true);
      await page.evaluate(() => document.getElementById("editor").close());
      await openEditor("en");
      try{await page.waitForFunction(() => {const video=document.querySelector('[data-motion-live-preview] video.motion-media');return video?.src.includes("/api/branding/motion") && video.readyState >= 1 && video.videoWidth > 0;});}
      catch(error){report.savedMediaDiagnostics=await page.evaluate(()=>({html:document.querySelector('[data-motion-live-preview] .motion-canvas')?.innerHTML,fileId:AO.data.office.loginMotion.fileId,files:AO.data.files.filter(file=>file.scope==="MOTION").map(file=>({id:file.id,mime:file.mime}))}));throw error;}
      assert.deepEqual(await xy("headline"), lastPositions.en);
      await assertInside("headline");
      await page.evaluate(() => document.getElementById("editor").close());
    });
    await check("Saved layout is used on the real sign-in page without drag handles", async () => {
      await page.locator("#logoutButton").click();
      await page.locator("#authForm").waitFor();
      await page.locator('.auth-experience [data-motion-key="headline"]').waitFor();
      const layout = await page.locator('.auth-experience [data-motion-key="headline"]').evaluate(el => ({x: Number(el.style.getPropertyValue("--motion-x")), y: Number(el.style.getPropertyValue("--motion-y"))}));
      assert.deepEqual(layout, lastPositions.en);
      assert.equal(await page.locator(".auth-experience [data-motion-draggable]").count(), 0);
      await page.setViewportSize({width: 390, height: 844});
      await page.waitForFunction(()=>!document.querySelector(".auth-experience .login-motion"));
      assert.equal(await page.locator(".auth-experience .login-motion").count(), 0);
      await page.setViewportSize({width: 1290, height: 1000});
    });
    await check("An ordinary employee cannot open the motion editor or save office changes", async () => {
      for (const [key, value] of Object.entries({login: "motiondragowner", password})) await page.locator(`#authForm [name="${key}"]`).fill(value);
      await page.locator('#authForm [type="submit"]').click();
      await page.waitForFunction(() => !!AO.user);
      await page.evaluate(async password => AO.api("/api/employees", {method: "POST", body: {name: "همکار آزمایشی", role: "MEMBER", login: "motiondragmember", password, active: true, financeAccess: false, capacityHours: 8}}), password);
      await page.locator("#logoutButton").click();
      await page.locator("#authForm").waitFor();
      for (const [key, value] of Object.entries({login: "motiondragmember", password})) await page.locator(`#authForm [name="${key}"]`).fill(value);
      await page.locator('#authForm [type="submit"]').click();
      await page.waitForFunction(() => AO.user?.role === "MEMBER");
      await page.evaluate(() => {AO.navigate("settings"); AO.actions["edit-login-motion"]();});
      assert.equal(await page.locator('[data-action="edit-login-motion"]').count(), 0);
      assert.equal(await page.locator("#editor").evaluate(el => el.open), false);
      const before = savedMotion();
      const status = await page.evaluate(async motion => (await fetch("/api/office", {method: "PATCH", credentials: "same-origin", headers: {"content-type": "application/json", "x-csrf-token": AO.csrf}, body: JSON.stringify({loginMotion: motion})})).status, before);
      assert.equal(status, 403);
      assert.deepEqual(savedMotion(), before);
    });
    assert.deepEqual(report.pageErrors, []);
    report.passed = true;
  } catch (error) {
    report.passed = false;
    report.failure = {message: error.message, stack: error.stack};
    console.error(error);
    process.exitCode = 1;
    if (page) await page.screenshot({path: path.join(output, "motion-drag-failure.png")}).catch(() => {});
  } finally {
    if (browser) await browser.close();
    if (server?.exitCode === null) await new Promise(resolve => {server.once("exit", resolve); server.kill("SIGTERM");});
    report.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(output, "motion-drag-ui.json"), JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify({passed: report.passed, checks: report.checks.length, pageErrors: report.pageErrors, failure: report.failure, screenshots: report.screenshots}, null, 2));
  }
})();
