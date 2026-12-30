export function wireGlobals({ lightboxImg, lightboxTitle, lightboxDownloadLink, lightboxModal, lightboxCloseBtn, lightboxBackdrop }) {
  window.openImageLightbox = function (url, filename) {
    lightboxImg.src = url;
    lightboxTitle.textContent = filename || "Image Preview";
    lightboxDownloadLink.href = url;
    lightboxModal.classList.remove("hidden");
  };

  window.closeLightbox = function () {
    lightboxModal.classList.add("hidden");
    lightboxImg.src = "";
  };

  lightboxCloseBtn?.addEventListener("click", window.closeLightbox);
  lightboxBackdrop?.addEventListener("click", window.closeLightbox);

  window.copyCode = function (btn) {
    const pre = btn.closest(".code-block-wrapper").querySelector("pre code");
    if (!pre) return;
    navigator.clipboard.writeText(pre.innerText).then(() => {
      const original = btn.textContent;
      btn.textContent = "Copied!";
      setTimeout(() => (btn.textContent = original), 2000);
    });
  };
}
