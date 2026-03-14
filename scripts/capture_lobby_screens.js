const puppeteer = require('puppeteer');
const fs = require('fs');
(async ()=>{
  const browser = await puppeteer.launch({headless:true});
  const page = await browser.newPage();
  await page.goto('http://localhost:8000', {waitUntil:'networkidle2'});
  await page.screenshot({path:'screenshots/login.png', fullPage:true});
  // click register link
  await page.evaluate(()=>{ const el = document.querySelector('#show-register'); if(el) el.click(); });
  await page.waitForSelector('#register-form', {visible:true});
  await page.screenshot({path:'screenshots/register.png', fullPage:true});
  // go back to login
  await page.evaluate(()=>{ const el = document.querySelector('#show-login'); if(el) el.click(); });
  await page.waitForSelector('.login-panel', {visible:true});
  // login with test user (create first)
  // attempt to register test user
  const username = 'puppet_test_'+Date.now();
  await page.evaluate(()=>{ const el = document.querySelector('#show-register'); if(el) el.click(); });
  await page.type('#reg-username', username);
  await page.type('#reg-password', 'pass123');
  await page.evaluate(()=>{ const b = document.querySelector('#register-form button'); if(b) b.click(); });
  await new Promise(r=>setTimeout(r,800));
  // login
  await page.evaluate(()=>{ const el = document.querySelector('#show-login'); if(el) el.click(); });
  await page.type('#login-username', username);
  await page.type('#login-password', 'pass123');
  await page.evaluate(()=>{ const b = document.querySelector('#login-form button'); if(b) b.click(); });
  await page.waitForNavigation({waitUntil:'networkidle2', timeout:5000}).catch(()=>{});
  await new Promise(r=>setTimeout(r,800));
  await page.screenshot({path:'screenshots/lobby.png', fullPage:true});
  await browser.close();
  console.log('Screenshots saved in ./screenshots');
})();
