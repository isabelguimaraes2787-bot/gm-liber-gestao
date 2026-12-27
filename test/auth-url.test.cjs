const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const {runInNewContext} = require('node:vm');

const readPublic = name => readFileSync(join(__dirname,'../public',name),'utf8');
const html = readPublic('index.html');

test('formulários de acesso não serializam credenciais pelo envio nativo',() => {
  for (const [id,method] of Object.entries({
    loginForm:'post',recoverForm:'post',newPasswordForm:'post',changePasswordForm:'dialog'
  })) {
    const form = html.match(new RegExp('<form\\b[^>]*\\bid="'+id+'"[^>]*>[\\s\\S]*?</form>'))?.[0];
    assert.ok(form,id);
    assert.ok(form.includes('method="'+method+'"'),id);
    assert.doesNotMatch(form,/<(?:input|button)[^>]*\b(?:name|formaction|formmethod)\s*=/i,id);
  }
});

test('o endereço legado é limpo e o fragmento de recuperação é preservado',() => {
  const script = html.match(/<head>[\s\S]*?<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  const url = 'https://painel.example.invalid/?email=teste%40example.invalid&Password=ficticia&password=outra&confirmation=ficticia&ref=teste#type=recovery';
  const state = {page:'login'};
  let replaced;
  runInNewContext(script,{URL,window:{location:{href:url},history:{
    state,replaceState(current,title,address) {
      assert.equal(current,state);
      replaced = address;
    }
  }}});
  assert.equal(replaced,'/?ref=teste#type=recovery');
});

test('o envio do login é registrado antes de aguardar a conexão',async () => {
  const source = readPublic('painel.js');
  const form = {reset() {}};
  const elements = {loginForm:form,loginFeedback:{},login:{},logout:{}};
  let configReady;
  const config = new Promise(resolve => { configReady = resolve; });
  let shown = false;
  const context = {
    byId:id => elements[id],
    cloud:{init:() => config,hasPasswordLink:() => false,hasSession:() => false},
    bindPasswordForms:() => ({showLogin() { shown = true; }}),
    bindAccountDialog() {}
  };
  const boot = runInNewContext(source.slice(source.indexOf('async function startPanel()'),source.lastIndexOf('startPanel();')) +
    '\nstartPanel();',context);
  assert.equal(typeof form.onsubmit,'function');
  assert.equal(shown,false);
  configReady(true);
  await boot;
  assert.equal(shown,true);
});

test('Supabase recebe o e-mail e a senha somente no corpo do POST',async () => {
  const seen = [];
  const context = {
    URLSearchParams,
    location:{hash:''},
    sessionStorage:{getItem:() => null,setItem() {}},
    async fetch(url,options) {
      seen.push({url,options});
      const data = url === '/api/config' ? {url:'https://auth.example.invalid',key:'teste'} : {expires_in:3600};
      return {ok:true,status:200,json:async () => data};
    }
  };
  const text = readPublic('cloud.js').replace(/^export const cloud/,'globalThis.cloud');
  runInNewContext(text,context);
  await context.cloud.init();
  await context.cloud.signIn('teste@example.invalid','senha-ficticia');
  const [{url,options}] = seen.slice(1);
  assert.equal(url,'https://auth.example.invalid/auth/v1/token?grant_type=password');
  assert.equal(options.method,'POST');
  assert.equal(options.referrerPolicy,'no-referrer');
  assert.deepEqual(JSON.parse(options.body),{email:'teste@example.invalid',password:'senha-ficticia'});
});
