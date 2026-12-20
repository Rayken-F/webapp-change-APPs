function handleNav(view){
  if(view==="more"||view==="home"&&permission("home_enabled"))switchView(view);
  else toast("測試版開放公佈欄查詢與鼎世倉儲管理，其他功能請使用正式工作台。");
}
