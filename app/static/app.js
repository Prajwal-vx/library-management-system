(() => {
  // Give every POST a predictable "working" state without changing its server-side behaviour.
  const restoreSubmit = () => {
    document.querySelectorAll("form[data-submitting]").forEach((form) => {
      delete form.dataset.submitting;
      form.querySelectorAll("[aria-busy='true']").forEach((button) => {
        button.removeAttribute("aria-busy");
        button.disabled = false;
        button.classList.remove("is-loading");
        if (button.dataset.originalHtml !== undefined) {
          button.innerHTML = button.dataset.originalHtml;
          delete button.dataset.originalHtml;
        } else if (button.dataset.originalValue !== undefined) {
          button.value = button.dataset.originalValue;
          delete button.dataset.originalValue;
        }
      });
    });
  };

  document.querySelectorAll("form[method='post']").forEach((form) => {
    form.addEventListener("submit", (event) => {
      if (form.dataset.submitting === "true") {
        event.preventDefault();
        return;
      }
      const button = form.querySelector('button:not([type="button"]):not([type="reset"]), input[type="submit"]');
      if (!button) return;
      form.dataset.submitting = "true";
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      button.classList.add("is-loading");
      const spinner = document.createElement("span");
      spinner.className = "spinner-border spinner-border-sm me-2";
      spinner.setAttribute("aria-hidden", "true");
      if (button instanceof HTMLInputElement) {
        button.dataset.originalValue = button.value;
        if (button.dataset.loadingText) button.value = button.dataset.loadingText;
      } else {
        button.dataset.originalHtml = button.innerHTML;
        const text = document.createElement("span");
        text.textContent = button.dataset.loadingText || button.textContent.trim();
        button.replaceChildren(spinner, text);
      }
    });
  });

  // Forms restored from the browser's back/forward cache must be usable again.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) restoreSubmit();
  });

  const button = document.querySelector(".mobile-menu-toggle");
  const navigation = document.querySelector("#primary-navigation");
  if (!button || !navigation) return;

  const closeButton = navigation.querySelector(".nav-close");
  const icon = button.querySelector("use");
  const backdrop = document.createElement("div");
  backdrop.className = "nav-backdrop";
  backdrop.hidden = true;
  document.body.appendChild(backdrop);

  const setExpanded = (expanded) => {
    button.setAttribute("aria-expanded", String(expanded));
    button.setAttribute("aria-label", expanded ? "Close navigation menu" : "Open navigation menu");
    button.title = expanded ? "Close navigation menu" : "Open navigation menu";
    if (icon) icon.setAttribute("href", expanded ? "#icon-close" : "#icon-menu");
    navigation.classList.toggle("is-open", expanded);
    backdrop.hidden = !expanded;
    document.body.classList.toggle("nav-open", expanded);
  };
  const closeAndFocus = () => {
    setExpanded(false);
    button.focus();
  };

  button.addEventListener("click", () => {
    const expanded = button.getAttribute("aria-expanded") === "true";
    setExpanded(!expanded);
    if (!expanded) navigation.querySelector(".nav-link")?.focus();
  });
  closeButton?.addEventListener("click", closeAndFocus);
  backdrop.addEventListener("click", closeAndFocus);
  navigation.querySelectorAll(".nav-link").forEach((link) => link.addEventListener("click", () => setExpanded(false)));
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || button.getAttribute("aria-expanded") !== "true") return;
    closeAndFocus();
  });
  window.addEventListener("resize", () => {
    if (window.innerWidth > 1199 && button.getAttribute("aria-expanded") === "true") setExpanded(false);
  });
})();
