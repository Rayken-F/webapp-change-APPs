// Run with Playwright and Chromium. All resources are served from this checkout.
const {chromium} = require("playwright");
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const root = path.resolve(__dirname, "../..");
const origin = "https://ds.test";
for (const [width, height, route] of [[390,844,"ds-app"],[360,640,"ds-app"],[1366,768,"ds-app"]]) {
  test("invite signup " + route + " at " + width, async t => {
    const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || "/usr/bin/chromium",args:["--no-sandbox"]});
    t.after(()=>browser.close());
    const page = await browser.newPage({viewport:{width,height},isMobile:width<600,hasTouch:width<600,serviceWorkers:"block"});
    page.setDefaultTimeout(4000);
    const code=width===390?"🦉":width===360?"0075":" DS 邀請　🔑！#　"+crypto.randomUUID().repeat(3)+" ";
    const password=crypto.randomUUID();
    const calls=[], errors=[], logs=[];
    page.on("pageerror", e=>errors.push(e.message));
    page.on("console", m=>logs.push(m.text()));
    let mode="reject";
    await page.route("**/*", async r=>{
      const req=r.request(), url=new URL(req.url());
      if(url.origin!==origin) {
        if(req.method()!=="POST")return r.abort();
        const data=JSON.parse(req.postData());
        calls.push({url:req.url(),data});
        await new Promise(resolve=>setTimeout(resolve,70));
        const json=mode==="reject" ? {ok:false,code:"INVITE_INVALID",message:code+password}
          : mode==="closed" ? {ok:false,code:"SIGNUP_CLOSED"}
          : mode==="legacy" ? {ok:false,code:"IQCC_ERROR",message:password}
          : mode==="unexpected" ? {ok:true,message:code+password}
          : {ok:true,signup:data.stage==="check"?"verified":"pending"};
        return r.fulfill({json,headers:{"access-control-allow-origin":"*"}});
      }
      const file=path.join(root,url.pathname,url.pathname.endsWith("/")?"index.html":"");
      if(!file.startsWith(root+path.sep) || !fs.existsSync(file))return r.abort();
      return r.fulfill({path:file});
    });
    await page.goto(origin+"/"+route+"/");
    const entry=page.locator(".ds-signup-entry"), logo=page.locator("#loginView .brand-mark");
    const dialog=page.locator("dialog.ds-signup"), go=dialog.locator("button[type=submit]");
    const fields=dialog.locator("input");
    const tap=()=>width<600?logo.tap():logo.click();
    async function open(){
      assert.equal(await entry.isVisible(),false);
      await tap();await tap();
      assert.equal(await entry.isVisible(),false);
      await tap();await entry.click();
      assert.equal(await fields.nth(0).getAttribute("type"),"password");
      assert.equal(await fields.nth(1).isVisible(),false);
    }
    async function verify(){
      mode="ok";await fields.nth(0).fill(code);await go.click();
      await fields.nth(1).waitFor({state:"visible"});
      assert.equal(await fields.nth(0).inputValue(),"");
    }
    async function fill(){
      assert.deepEqual(await dialog.locator("label:visible").allTextContents(),["完整姓名","帳號","密碼"]);
      assert.equal(await dialog.locator("input:visible,select:visible,textarea:visible").count(),3);
      assert.equal(await fields.nth(3).getAttribute("type"),"password");
      for(const [i,v] of ["驗收人員","TEST.01","      "].entries())await fields.nth(i+1).fill(v);
      const n=calls.length;
      await go.click();await dialog.getByText("密碼不能全是空白。").waitFor();
      await fields.nth(1).fill("   ");await fields.nth(3).fill(password);
      await go.click();assert.equal(calls.length,n);
      await dialog.getByText("請輸入完整姓名。").waitFor();
      await fields.nth(1).fill(" 驗收人員 ");
    }
    await open();assert.equal(calls.length,0);
    assert.equal(await fields.first().getAttribute("maxlength"),null);
    assert.equal(await fields.first().getAttribute("pattern"),null);
    await fields.first().fill("　  ");await go.click();
    await dialog.getByText("請輸入邀請碼。").waitFor();
    assert.equal(calls.length,0);
    await fields.nth(0).fill(code);await go.click();await dialog.getByText(/邀請碼無效/).waitFor();
    assert.deepEqual(Object.keys(calls[0].data).sort(),["api","client_version","invite_code","request_id","stage"]);
    await verify();await fill();
    assert.equal(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth),true);
    if(process.env.DS_SIGNUP_CAPTURE)await page.screenshot({path:path.join(process.env.DS_SIGNUP_CAPTURE,"entry-"+width+".png")});
    await page.keyboard.press("Escape");await dialog.waitFor({state:"hidden"});
    assert.ok((await fields.evaluateAll(ns=>ns.every(n=>n.value===""))));
    await open();await verify();await fill();
    mode="reject";await go.click();await dialog.getByText(/邀請碼無效/).waitFor();
    assert.equal(await fields.nth(1).isVisible(),false);
    await verify();await fill();
    mode="closed";await go.click();await dialog.getByText(/目前未開放註冊/).waitFor();
    assert.equal(await fields.nth(1).isVisible(),false);
    assert.ok(await fields.evaluateAll(ns=>ns.every(n=>n.value==="")));
    await verify();await fill();
    assert.ok(calls.every(c=>c.data.invite_code===code));
    const prior=calls.length;
    await go.evaluate(btn=>{btn.click();btn.click();});
    await dialog.getByText("已送出註冊").waitFor();
    assert.equal(calls.length,prior+1);
    const last=calls.at(-1);
    assert.equal(last.data.api,"workstation_signup");
    assert.deepEqual(Object.keys(last.data).sort(),["api","client_version","display_name","invite_code","password","request_id","stage","user_id"]);
    assert.equal(last.data.password,password);assert.equal(last.data.invite_code,code);
    assert.equal(last.data.stage,"register");assert.equal(last.data.display_name,"驗收人員");
    assert.ok(await fields.evaluateAll(ns=>ns.every(n=>n.value==="")));
    assert.equal(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth),true);
    await go.click();await open();
    mode="legacy";await fields.nth(0).fill(code);await go.click();
    await dialog.getByText(/目前無法受理註冊/).waitFor();
    assert.equal(await fields.nth(1).isVisible(),false);
    mode="unexpected";await fields.nth(0).fill(code);await go.click();
    await dialog.getByText(/暫時無法驗證/).waitFor();
    assert.equal(await fields.nth(1).isVisible(),false);
    await dialog.getByRole("button",{name:"關閉註冊"}).click();
    const trace=JSON.stringify([logs,calls.map(c=>c.url),await page.evaluate(()=>[location.href,document.body.innerText,localStorage,sessionStorage])]);
    for(const secret of [code,password])assert.equal(trace.includes(secret),false);
    assert.deepEqual(errors,[]);
    if(route==="ds-app"){
      await page.locator("#loginAccount").fill("QA.TEST");await page.locator("#loginPassword").fill("fixture");
      await page.locator("#loginBtn").click();
      await page.waitForTimeout(300);
      assert.equal(calls.at(-1).data.api,"workstation_login");
    }
  });
}
