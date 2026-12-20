// Mounted once, after opening More. No account, token or row is put in markup.
export function install(host){
  const grid=document.getElementById("moreGrid");
  grid.insertAdjacentHTML("beforebegin",`
    <style>
      #fieldBox[hidden],#fieldBox [hidden],#fieldBox:not([hidden]) + #moreGrid.no-other-tools{display:none!important}
      /* The DS floating navigation must leave room for the warehouse menu and TOP. */
      html:not(.ds-keyboard-open):not(.ds-child-input-focus) #appShell.module-mode #moduleFrameHost .module-frame[data-module-key="dafu"]:not(.hidden){
        height:calc(100% - var(--ds-nav-real-h,66px) - var(--ds-shell-nav-bottom,8px) - 4px)!important
      }
      /* ENTRY STYLES */
    </style>
    <!-- ENTRY CARD -->
  `);
  const box=document.getElementById("fieldBox");
  return createWarehouse({...host,status(message,mode){
    box.hidden=!message||mode==="unavailable";
  }});
}
