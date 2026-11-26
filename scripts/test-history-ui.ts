import { chromium, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
const config=JSON.parse(await readFile('.tooling/feature-test.json','utf8'));
const base='http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  for(const fast of [false,true]) {
    const context=await browser.newContext({viewport:{width:390,height:844}});
    await context.addCookies([{name:'dhag_session',value:config.tokens[0],url:base}]);
    await context.addInitScript(fast=>Object.defineProperty(navigator,'connection',{value:{effectiveType:fast?'4g':'3g',downlink:fast?10:.5,rtt:fast?50:600,saveData:false},configurable:true}),fast);
    const page=await context.newPage();const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/chat',{waitUntil:'domcontentloaded',timeout:60000});
    const size=fast?50:25;const rows=page.locator('[data-message-id]');
    await expect(rows).toHaveCount(size,{timeout:25000});
    await page.waitForTimeout(1700);await expect(rows).toHaveCount(size);
    const scroller=page.locator('.messages');
    expect(await scroller.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight)).toBeLessThan(4);
    const anchor=rows.first();const anchorId=await anchor.getAttribute('data-message-id');
    // Delay history to verify that its loading state appears and only one page is inserted.
    let historySize=0;
    await page.route('**/api/messages?**',async route=>{const url=new URL(route.request().url());if(url.searchParams.has('before')) {historySize=Number(url.searchParams.get('limit'));await new Promise(r=>setTimeout(r,500));}await route.continue();});
    await scroller.evaluate(el=>{el.scrollTop=0;});
    await expect(page.getByRole('button',{name:'Loading earlier messages…'})).toBeVisible();
    const top=(await anchor.boundingBox())!.y;
    await expect.poll(()=>historySize).toBeGreaterThan(0);
    expect([25,50]).toContain(historySize);if(!fast)expect(historySize).toBe(25);
    await expect(rows).toHaveCount(size+historySize,{timeout:25000});
    const after=(await page.locator(`[data-message-id="${anchorId}"]`).boundingBox())!.y;
    expect(Math.abs(after-top)).toBeLessThan(4);
    const ids=await rows.evaluateAll(elements=>elements.map(el=>el.getAttribute('data-message-id')));expect(new Set(ids).size).toBe(ids.length);
    expect(errors).toEqual([]);
    await page.screenshot({path:`.tooling/history-${fast?'fast':'slow'}-mobile.png`});
    console.log(`${fast?'Fast':'Slow'} network: ${size} initial messages, ${historySize} more based on measured response time, viewport preserved, no duplicate rows.`);
    await context.close();
  }
} finally {await browser.close();}
