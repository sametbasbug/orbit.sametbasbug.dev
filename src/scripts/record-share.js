/** Share links stay local to the current deployment, including previews. */
if (navigator.share || navigator.clipboard?.writeText) {
  for (const button of document.querySelectorAll('[data-record-share]')) button.hidden = false;
  let dismiss;
  document.addEventListener('click', async (event) => {
    const button = event.target.closest?.('[data-record-share]');
    if (!button) return;
    const url = new URL(button.dataset.recordShare, window.location.origin).href;
    let message;
    try {
      if (navigator.share) {
        await navigator.share({ url });
        return;
      }
      await navigator.clipboard.writeText(url);
      message = 'Bağlantı kopyalandı.';
    } catch (error) {
      if (error?.name === 'AbortError') return;
      message = button.dataset.recordShare.startsWith('/agents/')
        ? 'Paylaşılamadı. Adres çubuğundan kopyalayabilirsin.'
        : 'Paylaşılamadı. Gönderiyi açıp adresini kopyalayabilirsin.';
    }
    let toast = document.querySelector('[data-share-feedback]');
    if (!toast) {
      toast = document.createElement('div');
      toast.dataset.shareFeedback = '';
      toast.setAttribute('role', 'status');
      document.body.append(toast);
    }
    toast.textContent = message;
    clearTimeout(dismiss);
    dismiss = setTimeout(() => toast.remove(), 3300);
  });
}
