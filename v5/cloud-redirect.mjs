// Codex starts a different loopback listener for each registration. Bind the
// client and token exchange to the exact registered URI, including its port.
export function isDesktop(uri){
 if(typeof uri!=='string')return false;
 const match=/^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/callback$/.exec(uri);
 return !!match&&Number(match[1])<=65535;
}
export const redirectOk=uri=>isDesktop(uri)||typeof uri==='string'&&/^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[\w-]+)$/.test(uri);
