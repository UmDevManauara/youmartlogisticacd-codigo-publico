(() => {
  function begin(title) {
    if (!document.querySelector("#ym-progress-style")) {
      const style = document.createElement("style");
      style.id = "ym-progress-style";
      style.textContent = `dialog.ym-progress[open]{position:fixed;inset:0;max-width:none;max-height:none;width:100vw;height:100dvh;margin:0;box-sizing:border-box;border:0;border-radius:0;padding:28px;display:grid;place-items:center;background:#f5f8f7;color:#24343b;text-align:center;overscroll-behavior:none;touch-action:none} .ym-progress>div{max-width:360px}.ym-progress h2{font-size:24px;margin:20px 0 10px}.ym-progress p{font-size:15px;color:#53676f}.ym-progress-spinner{display:inline-block;width:44px;height:44px;border:4px solid #dce6e1;border-top-color:#087f73;border-radius:50%;animation:ym-progress-spin 1s linear infinite}@keyframes ym-progress-spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.ym-progress-spinner{animation:none}}`;
      document.head.append(style);
    }
    const previous = document.activeElement;
    previous?.blur();
    const dialog = document.createElement("dialog");
    dialog.className = "ym-progress";
    dialog.setAttribute("aria-label", title);
    const content = document.createElement("div");
    content.setAttribute("role", "status");
    content.setAttribute("aria-live", "polite");
    const spinner = document.createElement("span");
    spinner.className = "ym-progress-spinner";
    spinner.setAttribute("aria-hidden", "true");
    const heading = document.createElement("h2");
    heading.textContent = title;
    const message = document.createElement("p");
    message.textContent = "Aguarde um instante.";
    content.append(spinner, heading, message);
    dialog.append(content);
    dialog.addEventListener("cancel", (event) => event.preventDefault());
    document.body.append(dialog);
    dialog.showModal();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      dialog.close();
      dialog.remove();
      if (
        previous?.isConnected &&
        !previous.matches("input,textarea,select") &&
        !document.activeElement?.matches("input,textarea,select")
      )
        previous.focus({ preventScroll: true });
    };
  }
  async function run(title, work) {
    const end = begin(title);
    try {
      return await work();
    } finally {
      end();
    }
  }
  window.ymPwaProgress = { begin, run };
})();
