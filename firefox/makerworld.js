// Der Browser übergibt den ursprünglichen Klick wie gewohnt an Bambu Studio.
document.addEventListener('click', event => {
  if (!event.isTrusted) return;
  const link = event.composedPath().find(node => node instanceof HTMLAnchorElement);
  if (link && /^bambustudio:\/\/open\/?\?/i.test(link.href)) {
    browser.runtime.sendMessage({ action: 'studio', uri: link.href }).catch(() => {});
  }
}, true);
