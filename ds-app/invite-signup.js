// The gesture hides the entry only. Both steps are authorized by the DS backend.
(() => {
  "use strict";
  const login = document.querySelector("#loginView");
  const logo = login?.querySelector(".login-brand .brand-mark");
  const card = login?.querySelector(".login-card");
  if (!logo || !card || !window.DsAuthTransport || !window.HTMLDialogElement) return;

  const entry = document.createElement("button");
  entry.type = "button";
  entry.className = "ds-signup-entry";
  entry.textContent = "Sign up";
  entry.hidden = true;
  entry.setAttribute("aria-haspopup", "dialog");
  card.append(entry);
  logo.setAttribute("role", "button");
  logo.setAttribute("aria-label", "DS，連按三次顯示 Sign up");
  logo.tabIndex = 0;
  logo.classList.add("ds-signup-trigger");
  let taps = 0, timer;
  logo.addEventListener("keydown", event => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (!event.repeat) logo.click();
  });
  logo.addEventListener("click", () => {
    clearTimeout(timer);
    if (++taps < 3) {
      timer = setTimeout(() => { taps = 0; }, 1500);
      return;
    }
    taps = 0;
    entry.hidden = false;
    entry.focus();
  });

  const modal = document.createElement("dialog");
  modal.className = "ds-signup";
  modal.setAttribute("aria-labelledby", "dsSignupHeading");
  modal.setAttribute("aria-describedby", "dsSignupHelp");
  modal.innerHTML = `
    <div class="ds-signup-heading">
      <div><span class="eyebrow">DS · SIGN UP</span><h2 id="dsSignupHeading"></h2></div>
      <button type="button" class="icon-btn" aria-label="關閉註冊">×</button>
    </div>
    <p id="dsSignupHelp"></p>
    <form method="dialog" autocomplete="off">
      <fieldset>
        <label>邀請碼
          <input type="password" autocomplete="off" autocapitalize="none" spellcheck="false"
                 required maxlength="64" placeholder="輸入管理員提供的邀請碼">
        </label>
      </fieldset>
      <fieldset hidden disabled>
        <label>姓名<input autocomplete="name" required maxlength="40" placeholder="請填寫真實姓名"></label>
        <label>帳號<input autocomplete="username" required minlength="3" maxlength="40"
               autocapitalize="none" spellcheck="false" placeholder="3 至 40 碼，以英文或數字開頭"></label>
        <label>密碼<input type="password" required minlength="6" maxlength="64"
               autocomplete="new-password" placeholder="6 至 64 碼"></label>
        <label>確認密碼<input type="password" required minlength="6" maxlength="64"
               autocomplete="new-password" placeholder="再輸入一次密碼"></label>
      </fieldset>
      <div class="ds-signup-status" role="status" aria-live="polite"></div>
      <button class="primary-btn" type="submit"></button>
    </form>`;
  document.body.append(modal);

  const [code, name, account, password, confirm] = modal.querySelectorAll("input");
  const title = modal.querySelector("h2"), help = modal.querySelector("p");
  const status = modal.querySelector('[role="status"]');
  const form = modal.querySelector("form");
  const submit = form.querySelector("button"), close = modal.querySelector(".icon-btn");
  const [first, second] = form.querySelectorAll("fieldset");
  let stage, request, invitation = "";
  const messages = new Map([
    ["INVITE_INVALID","邀請碼無效或已更換，請向管理員確認。"],
    ["SIGNUP_BUSY","目前驗證次數較多，請稍候一分鐘再試。"],
    ["SIGNUP_CONFLICT","姓名或帳號已使用，請聯絡管理員確認。"],
    ["SIGNUP_INPUT","請檢查姓名、帳號格式和密碼長度。"],
    ["SIGNUP_CLOSED","目前未開放註冊，請聯絡管理員。"],
    ["API_ROUTE_NOT_FOUND","目前未開放註冊，請聯絡管理員。"],
    ["IQCC_ERROR","目前無法受理註冊，請聯絡管理員。"]
  ]);
  function show(next) {
    stage = next;
    status.textContent = "";
    first.hidden = first.disabled = next !== "check";
    second.hidden = second.disabled = next !== "register";
    if (next !== "register") {
      invitation = "";
      form.reset();
    }
    if (next === "check") {
      title.textContent = "驗證邀請碼";
      help.textContent = "請先驗證邀請碼，再建立鼎世工作台帳號。";
      submit.textContent = "驗證邀請碼";
    } else if (next === "register") {
      title.textContent = "建立帳號";
      help.textContent = "送出後，由管理員啟用帳號並設定使用權限。";
      submit.textContent = "送出註冊";
    } else {
      title.textContent = "已送出註冊";
      help.textContent = "請等管理員啟用帳號後，再回鼎世工作台登入。";
      submit.textContent = "返回登入";
    }
    modal.scrollTop = 0;
  }
  function dismiss() {
    request?.abort();
    request = null;
    invitation = "";
    form.reset();
    close.disabled = submit.disabled = false;
    entry.hidden = true;
    taps = 0;
    if (modal.open) modal.close();
    if (!login.classList.contains("hidden")) logo.focus({preventScroll:true});
  }
  entry.addEventListener("click", () => {
    show("check");
    modal.showModal();
    code.focus();
  });
  close.addEventListener("click", dismiss);
  modal.addEventListener("cancel", event => {
    event.preventDefault();
    if (!close.disabled) dismiss();
  });
  new MutationObserver(() => {
    if (login.classList.contains("hidden")) dismiss();
  }).observe(login, {attributes:true, attributeFilter:["class"]});
  window.addEventListener("pagehide", dismiss);

  form.addEventListener("input", () => { if (!request) status.textContent = ""; });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (request || !modal.open) return;
    if (stage === "pending") return dismiss();
    const registering = stage === "register";
    const payload = {stage, invite_code:registering ? invitation : code.value.trim()};
    if (!registering && !/^[A-Za-z0-9_-]{12,64}$/.test(payload.invite_code)) {
      status.textContent = "請輸入 12 至 64 碼邀請碼，可用英文字母、數字、連字號及底線。";
      return code.focus();
    }
    if (registering) {
      if (!name.value.trim()) {
        status.textContent = "請輸入姓名。";
        return name.focus();
      }
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,39}$/.test(account.value.trim())) {
        status.textContent = "帳號需以英文或數字開頭，其餘可用英文、數字、點、底線或連字號。";
        return account.focus();
      }
      if (!password.value.trim() || password.value !== confirm.value) {
        status.textContent = "請確認兩次密碼相同，且不能全是空白。";
        return confirm.focus();
      }
      Object.assign(payload, {user_id:account.value.trim(), display_name:name.value.trim(), password:password.value});
    }
    const active = request = new AbortController();
    submit.disabled = true;
    close.disabled = registering;
    (registering ? second : first).disabled = true;
    status.textContent = registering ? "正在送出註冊…" : "正在驗證…";
    try {
      const cfg = window.DS_PORTAL_CONFIG;
      const api = window.DsAuthTransport.create({url:cfg.AUTH_API_URL, clientVersion:cfg.AUTH_CLIENT_VERSION});
      const result = await api.post("workstation_signup", payload, {signal:active.signal});
      if (request !== active) return;
      if (result.signup !== (registering ? "pending" : "verified")) throw new Error();
      if (!registering) {
        invitation = payload.invite_code;
        code.value = "";
      }
      show(result.signup === "verified" ? "register" : "pending");
    } catch (error) {
      if (request !== active) return;
      const message = registering && error.code === "IQCC_ERROR" ? null : messages.get(error.code);
      if (!message || error.code === "INVITE_INVALID" || error.code === "SIGNUP_CLOSED") show("check");
      status.textContent = message || (registering ?
        "無法確認結果，請先洽管理員查詢帳號，避免重複送出。" : "暫時無法驗證邀請碼，請稍後再試。");
      code.value = password.value = confirm.value = "";
    } finally {
      if (request === active) {
        request = null;
        submit.disabled = close.disabled = false;
        first.disabled = first.hidden;
        second.disabled = second.hidden;
        (stage === "pending" ? submit : stage === "check" ? code : name).focus();
      }
    }
  });
})();
