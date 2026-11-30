export function deliveryValueHtml(value, delivery, escapeHtml) {
  const escaped = escapeHtml(value);
  const link = delivery === "direct" && /^https:\/\//i.test(value);
  const display = link
    ? `<a data-user-content href="${escaped}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${escaped}</a>`
    : `<code data-user-content>${escaped}</code>`;
  return `<span class="wl-delivery-value">${display}<button type="button" class="wl-secondary" data-copy-delivery aria-label="Copy ${delivery === "steam" ? "Steam key" : "download link"}">Copy</button><small role="status"></small></span>`;
}

export async function handleDeliveryCopy(event) {
  const button = event.target.closest?.("[data-copy-delivery]");
  if (!button) return;
  const row = button.closest(".wl-delivery-value");
  const value = row.querySelector("[data-user-content]");
  const status = row.querySelector('[role="status"]');
  try {
    await navigator.clipboard.writeText(value.textContent);
  } catch {
    // Embedded browsers can deny Clipboard API access. Leave the value
    // selected for manual copying if the browser also refuses the fallback.
    const range = document.createRange();
    range.selectNodeContents(value);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    let copied = false;
    try { copied = document.execCommand("copy"); } catch { /* Selection stays available. */ }
    if (!copied) {
      status.textContent = "Selected. Copy manually.";
      return;
    }
  }
  status.textContent = "Copied";
}
