const supportRoutes = {
  verify: "/admin-api/v1/customer-email-verification",
  password: "/admin-api/v1/customer-password-recovery",
};

export function renderCustomerSupport(email, escapeHtml) {
  return `<section class="panel customer-tool"><details id="customer-recovery">
    <summary><span><strong>Help with sign-in or email verification</strong><small>Create a link you can share in a support reply</small></span></summary>
    <form id="customer-recovery-form" class="stack-form">
      <label>What does the customer need?<select name="purpose">
        <option value="verify">Verify email · customer can sign in</option>
        <option value="password">Recover password · customer cannot sign in</option>
      </select></label>
      <p data-verification-help>Use this when the customer can sign in but email verification is blocking a purchase claim. Ask them to open the link, then refresh their WonderLang account.</p>
      <p data-password-help hidden>A password recovery link lets the customer set a new password, verifies their email when used, and signs out their other sessions. The link expires after 30 minutes.</p>
      <label>Customer email<input name="email" type="email" required maxlength="254" autocomplete="off" value="${escapeHtml(email || "")}"></label>
      <label>Audit reason<textarea name="reason" required minlength="10" maxlength="500"></textarea></label>
      <label data-ownership-check hidden><input name="ownershipVerified" type="checkbox" disabled> I verified this customer's identity and ownership of this email or purchase.</label>
      <button class="button primary" type="submit">Create email verification link</button>
    </form>
    <div id="customer-recovery-result" role="status" aria-live="polite"></div>
  </details></section>`;
}

export function bindCustomerSupport({ api, escapeHtml }) {
  const panel = document.getElementById("customer-recovery");
  if (!panel) return;
  const form = panel.querySelector("form");
  const result = panel.querySelector("#customer-recovery-result");
  const purpose = form.elements.purpose;
  const submit = form.querySelector('button[type="submit"]');
  const ownership = form.elements.ownershipVerified;

  function showPurpose() {
    const password = purpose.value === "password";
    form.querySelector("[data-verification-help]").hidden = password;
    form.querySelector("[data-password-help]").hidden = !password;
    form.querySelector("[data-ownership-check]").hidden = !password;
    ownership.disabled = !password;
    ownership.required = password;
    submit.textContent = password ? "Create password recovery link" : "Create email verification link";
    result.replaceChildren();
  }

  purpose.addEventListener("change", showPurpose);
  document.querySelectorAll("[data-open-customer-support]").forEach(button => button.addEventListener("click", () => {
    if (submit.disabled) return;
    form.reset();
    purpose.value = button.dataset.openCustomerSupport;
    showPurpose();
    panel.open = true;
    panel.scrollIntoView({ block: "start" });
    purpose.focus({ preventScroll: true });
  }));

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const action = purpose.value;
    const data = new FormData(form);
    const email = data.get("email");
    const password = action === "password";
    const name = password ? "Password recovery link" : "Email verification link";
    submit.disabled = true;
    purpose.disabled = true;
    result.textContent = `Creating ${name.toLowerCase()}…`;
    try {
      const body = { email, reason: data.get("reason"), ...(password ? { ownershipVerified: data.get("ownershipVerified") === "on" } : {}) };
      const response = await api(supportRoutes[action], { method: "POST", body });
      const expiry = response.expiresAt ? ` Expires ${escapeHtml(new Date(response.expiresAt).toLocaleString())}.` : "";
      const instructions = password ? "" : " Ask the customer to open it, then tap Refresh account.";
      result.innerHTML = `<p>${name} created. Share it privately with <strong>${escapeHtml(response.email || email)}</strong>.${expiry}${instructions}</p>
        <label>${name}<input data-recovery-link readonly></label>
        <button type="button" class="button secondary" data-copy-recovery>Copy link</button><p data-copy-status></p>`;
      const link = result.querySelector("[data-recovery-link]");
      link.value = response.link;
      result.querySelector("[data-copy-recovery]").addEventListener("click", async () => {
        const status = result.querySelector("[data-copy-status]");
        try {
          await navigator.clipboard.writeText(response.link);
          status.textContent = "Link copied.";
        } catch {
          link.select();
          status.textContent = "Select and copy the link above.";
        }
      });
    } catch (error) {
      result.textContent = error.message;
    } finally {
      submit.disabled = false;
      purpose.disabled = false;
    }
  });
}
