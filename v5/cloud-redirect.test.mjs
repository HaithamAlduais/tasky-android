import test from 'node:test';
import assert from 'node:assert/strict';
import {redirectOk,isDesktop} from './cloud-redirect.mjs';
import {readGrant} from './authorize-page.mjs';
test('Tasky accepts a complete grant or intact suffix with Arabic copy formatting, never an activation credential',()=>{
 const secret='aB_9-'+'0'.repeat(17);
 assert.equal(readGrant('\u200fmain.\u200e'+secret+'\n'),'main.'+secret);
 assert.equal(readGrant(secret),'main.'+secret);
 for(const v of ['main.',null,{},'main.'+'x'.repeat(32),'main.'+'x'.repeat(43),'unknown.'+secret,'main.'+secret.slice(1)])assert.equal(readGrant(v),null);
});
test('Codex local registration and supported ChatGPT redirects',()=>{
 for(const port of [50975,50979,65535]){
  const uri='http://127.0.0.1:'+port+'/callback';
  assert.ok(isDesktop(uri)&&redirectOk(uri));
 }
 for(const uri of ['https://chatgpt.com/connector_platform_oauth_redirect','https://chatgpt.com/connector/oauth/example-123']){
  assert.ok(redirectOk(uri)&&!isDesktop(uri));
 }
});
test('registration does not open arbitrary redirect destinations',()=>{
 for(const uri of [null,'http://127.0.0.1:0/callback','http://127.0.0.1:65536/callback','http://127.0.0.1:41000/other','http://127.0.0.1:41000/callback?next=x','http://127.0.0.1.example.org:4000/callback','http://192.168.0.2:4000/callback','https://chatgpt.com.example.org/connector/oauth/x'])assert.equal(redirectOk(uri),false);
});
