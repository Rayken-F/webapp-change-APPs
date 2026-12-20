function renderMore(){
  for(const id of ["navDaily","navDashboard","navGrinding"]){
    $(id).disabled=true;
    $(id).classList.add("locked");
    $(id).title="正式工作台功能";
  }
  const tools=[["iqc_correction_enabled","IQC 異常處理"],["iqc_image_enabled","IQC 圖像辨識"],["stamp_shipping_enabled","OQC 庫存掃描／裝框"]].filter(([key])=>permission(key));
  $("moreGrid").innerHTML=tools.map(([,label])=>'<button type="button" disabled class="tool-card"><strong>'+label+'</strong><span>請從正式工作台開啟</span></button>').join("");
}
