  $("reuseDS").onclick=()=>{
    if(authTask||!storedToken(shared.AUTH_TOKEN_KEY))return;
    sessionStorage.setItem(reuseFlag,"1");
    $("loginPassword").value="";
    void tryRestore();
  };
  $("refreshPriorityBtn").onclick=()=>loadHomeDataSafe();
  $("statusFilters").querySelectorAll("[data-status]").forEach(btn=>btn.addEventListener("click",()=>{
    state.filter=btn.dataset.status;
    $("statusFilters").querySelectorAll("[data-status]").forEach(x=>x.classList.toggle("active",x===btn));
    renderPriorities();
  }));
  document.addEventListener("click",e=>{
    if(!$("userMenu").contains(e.target)&&!$("userButton").contains(e.target))$("userMenu").classList.add("hidden");
  });
}
function warehouseIdentity(){
  const user=state.authUser, permissions=state.profile?.permissions;
  if(!user?.account || !permissions || !boundToken || boundToken!==getToken())return null;
  if(Object.hasOwn(permissions,"dafu_warehouse_enabled") && permissions.dafu_warehouse_enabled!==true)return null;
  return {account:String(user.account).trim().toUpperCase(),token:boundToken,expires:verifiedSession?.expiresAt||0};
}
window.DS_PORTAL_BRIDGE=Object.freeze({getProfile:()=>state.profile});
const warehouse=createWarehouse({
  identity:warehouseIdentity,
  enter:()=>openModule("dafu","./warehouse.html?v=091-ds","鼎世倉儲管理","more"),
  back:()=>switchView("more"),
  expired:()=>endSession("登入已失效，請重新登入。")
});
async function init(){
  if(window.top!==window.self)return;
  bind();hydrateRememberedLogin();
  await installBottomNavHeightObserver();
  bindSessionLifecycle();
  tryRestore();
}
init();
