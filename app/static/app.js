(() => {
  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/service-worker.js').catch(() => {}));
  }

  const voiceButton = document.querySelector('#voice-search');
  if (voiceButton) {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) voiceButton.hidden = true;
    else voiceButton.addEventListener('click', () => {
      const recognition = new SpeechRecognition(); recognition.lang = 'en-US';
      recognition.onresult = (event) => { const input = document.querySelector('#book-search'); input.value = event.results[0][0].transcript; input.form.requestSubmit(); };
      recognition.onerror = () => voiceButton.setAttribute('aria-label', 'Voice search unavailable. Type your search instead.');
      recognition.start();
    });
  }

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

  const updateScrollableTables = () => {
    document.querySelectorAll(".table-responsive").forEach((region) => {
      const scrollable = region.scrollWidth > region.clientWidth + 1;
      region.toggleAttribute("tabindex", scrollable);
      if (scrollable) {
        region.setAttribute("role", "region");
        const heading = region.closest(".card, .panel")?.querySelector("h2, h3, caption");
        region.setAttribute("aria-label", `${heading?.textContent.trim() || "Library"} table; scroll horizontally to see all columns`);
      } else {
        region.removeAttribute("role");
        region.removeAttribute("aria-label");
      }
    });
  };
  updateScrollableTables();
  window.addEventListener("resize", updateScrollableTables, { passive: true });
  if (document.fonts?.ready) document.fonts.ready.then(updateScrollableTables);

  const passwordToggle = document.querySelector(".password-toggle");
  const passwordInput = document.querySelector("#password");
  if (passwordToggle && passwordInput) {
    passwordToggle.addEventListener("click", () => {
      const visible = passwordInput.type === "password";
      passwordInput.type = visible ? "text" : "password";
      const icon = passwordToggle.querySelector("use");
      if (icon) icon.setAttribute("href", visible ? "#login-eye-off" : "#login-eye");
      const label = visible ? "Hide password" : "Show password";
      passwordToggle.setAttribute("aria-label", label);
      passwordToggle.setAttribute("aria-pressed", String(visible));
      passwordToggle.title = label;
      passwordInput.focus();
    });
  }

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
    if (window.innerWidth <= 1199) navigation.toggleAttribute("inert", !expanded);
    backdrop.hidden = !expanded;
    document.body.classList.toggle("nav-open", expanded);
  };
  if (window.innerWidth <= 1199) navigation.setAttribute("inert", "");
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
    if (button.getAttribute("aria-expanded") !== "true") return;
    if (event.key === "Escape") {
      closeAndFocus();
      return;
    }
    if (event.key !== "Tab" || window.innerWidth > 1199) return;
    const focusable = navigation.querySelectorAll("a[href], button:not(:disabled), [tabindex]:not([tabindex='-1'])");
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault(); first.focus();
    }
  });
  window.addEventListener("resize", () => {
    if (window.innerWidth > 1199) {
      if (button.getAttribute("aria-expanded") === "true") setExpanded(false);
      navigation.removeAttribute("inert");
    } else if (button.getAttribute("aria-expanded") !== "true") {
      navigation.setAttribute("inert", "");
    }
  });
})();
