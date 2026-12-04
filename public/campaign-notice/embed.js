/* Compact notice for the separate MailerLite-hosted wonderlang.net website. */
(() => {
  const origin = new URL(document.currentScript.src).origin;
  const init = async () => {
    const box = document.getElementById('wl-campaign-notice');
    if (!box) return;
    let lang = 'en';
    try { lang = localStorage.getItem('wl_lang') || document.getElementById('wl-lang-select')?.value || 'en'; } catch {}
    lang = ({pt:'pt-BR', jp:'ja', kr:'ko', zh:'zh-CN', ua:'uk'})[lang] || lang;
    const supported = ['en','fr','de','es','es-MX','pt-BR','pt-PT','it','nl','sv','pl','uk','ru','id','ko','ja','zh-CN','ar'];
    if (!supported.includes(lang)) lang = 'en';
    try {
      const response = await fetch(`${origin}/campaign-notice/${lang}.json?v=20261204`);
      if (!response.ok) return;
      const copy = await response.json();
      const link = box.querySelector('a');
      link.textContent = `WonderLang Beyond · ${copy.campaignLive}`;
      link.style.cssText = 'color:#075843;font-weight:700;text-decoration:underline;font-size:18px';
      const description = document.createElement('p');
      description.innerHTML = copy.campaignRogue;
      description.style.cssText = 'margin:8px auto;max-width:760px;font-size:15px;line-height:1.55';
      const deadline = document.createElement('p');
      deadline.textContent = copy.campaignDeadline;
      deadline.style.cssText = 'margin:6px 0;font-size:13px';
      box.append(description, deadline);
      box.lang = lang;
      box.dir = lang === 'ar' ? 'rtl' : 'ltr';
    } catch { /* The English linked notice remains useful if localization is unavailable. */ }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
  else init();
})();
