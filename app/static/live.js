(() => {
  // Restore the scroll position after a live refresh so a student keeps their place.
  const savedScroll = sessionStorage.getItem("shelfwise:scroll");
  if (savedScroll !== null) {
    sessionStorage.removeItem("shelfwise:scroll");
    window.scrollTo(0, Number(savedScroll) || 0);
  }

  const page = document.querySelector("[data-live-page]");
  if (!page || !window.EventSource) return;

  const status = document.querySelector("[data-live-status]");
  const setStatus = (text, state) => {
    if (!status) return;
    status.textContent = text;
    status.dataset.state = state;
  };

  let banner = null;
  let pendingUpdate = false;
  const showRefreshBanner = () => {
    if (banner) return;
    banner = document.createElement("div");
    banner.id = "live-update-banner";
    banner.className = "live-update-banner";
    banner.setAttribute("role", "status");
    const text = document.createElement("span");
    text.textContent = "New library activity is available.";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-sm btn-primary";
    button.textContent = "Refresh now";
    button.addEventListener("click", () => window.location.reload());
    banner.append(text, button);
    document.body.appendChild(banner);
  };

  const isBusy = () => {
    const active = document.activeElement;
    if (active && (active.matches("input, textarea, select") || active.isContentEditable)) return true;
    return Boolean(document.querySelector("form[data-submitting='true']"));
  };

  const refresh = () => {
    if (document.visibilityState === "hidden" || isBusy()) {
      pendingUpdate = true;
      showRefreshBanner();
      return;
    }
    pendingUpdate = false;
    sessionStorage.setItem("shelfwise:scroll", String(window.scrollY));
    window.location.reload();
  };

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && pendingUpdate) refresh();
  });

  setStatus("Live updates on", "live");
  const source = new EventSource("/api/live");
  source.addEventListener("update", () => {
    setStatus("New activity — updating", "updating");
    refresh();
  });
  source.addEventListener("open", () => setStatus("Live updates on", "live"));
  source.addEventListener("error", () => setStatus("Reconnecting…", "offline"));
  window.addEventListener("online", () => setStatus("Live updates on", "live"));
})();
