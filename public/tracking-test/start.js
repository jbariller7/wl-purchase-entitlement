const enable = document.getElementById('enable');
const message = document.getElementById('status');

function canEnable() {
  if (window.top !== window.self || navigator.globalPrivacyControl ||
      new URLSearchParams(location.search).get('metaOptOut') === '1') {
    message.textContent = 'Tracking is unavailable in this context.';
    return false;
  }
  if (localStorage.getItem('wl_measurement') === 'no') {
    message.textContent = 'This browser declined tracking. Change your choice in the website footer to run a live test.';
    return false;
  }
  return true;
}

function storageError() {
  message.textContent = 'Allow site storage in this browser to save your choice.';
}

try {
  enable.disabled = !canEnable();
} catch { storageError(); }

enable.addEventListener('click', event => {
  if (!event.isTrusted) return;
  try {
    if (!canEnable()) return;
    localStorage.setItem('wl_measurement', 'yes');
    location.replace('/');
  } catch { storageError(); }
});
