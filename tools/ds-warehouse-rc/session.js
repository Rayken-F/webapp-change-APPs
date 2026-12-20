// RC-only session keys. An existing DS session can be explicitly referenced,
// never copied to the test key or removed by signing out of this shell.
const reuseFlag="ds-integration-091-use-ds";
let boundToken="";
function storedToken(key){
  return sessionStorage.getItem(key)||localStorage.getItem(key)||"";
}
function getToken(){
  return storedToken(sessionStorage.getItem(reuseFlag) ? shared.AUTH_TOKEN_KEY : CFG.AUTH_TOKEN_KEY);
}
function updateReuse(){
  $("reuseDS").classList.toggle("hidden",!storedToken(shared.AUTH_TOKEN_KEY));
}
function saveToken(token,remember){
  sessionStorage.removeItem(reuseFlag);
  localStorage.removeItem(CFG.AUTH_TOKEN_KEY);
  sessionStorage.removeItem(CFG.AUTH_TOKEN_KEY);
  (remember?localStorage:sessionStorage).setItem(CFG.AUTH_TOKEN_KEY,token);
}
function clearToken(){
  warehouse.clear();
  forgetVerifiedSession();
  resetHomeData();
  $("priorityList").replaceChildren();
  if(!sessionStorage.getItem(reuseFlag)){
    const old=boundToken||getToken();
    for(const area of [localStorage,sessionStorage]){
      if(area.getItem(CFG.AUTH_TOKEN_KEY)===old)area.removeItem(CFG.AUTH_TOKEN_KEY);
    }
  }
  boundToken="";
  sessionStorage.removeItem(reuseFlag);
}
