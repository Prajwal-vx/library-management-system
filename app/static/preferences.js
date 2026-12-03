(() => {
  "use strict";

  const STORAGE_KEY = "smart-library.display";
  const DEFAULTS = { textSize: "default", contrast: "default", motion: "default" };
  const VALID = {
    textSize: ["default", "large", "xlarge"],
    contrast: ["default", "high"],
    motion: ["default", "reduced"]
  };
  const root = document.documentElement;

  const readPreferences = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      return {
        textSize: VALID.textSize.includes(saved.textSize) ? saved.textSize : DEFAULTS.textSize,
        contrast: VALID.contrast.includes(saved.contrast) ? saved.contrast : DEFAULTS.contrast,
        motion: VALID.motion.includes(saved.motion) ? saved.motion : DEFAULTS.motion
      };
    } catch {
      return { ...DEFAULTS };
    }
  };

  const applyPreferences = (preferences) => {
    root.dataset.textSize = preferences.textSize;
    root.dataset.contrast = preferences.contrast;
    root.dataset.reduceMotion = preferences.motion === "reduced" ? "true" : "false";
  };

  const savePreferences = (preferences) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // Private browsing can block storage. The setting still applies for this page.
    }
  };

  let preferences = readPreferences();
  applyPreferences(preferences);

  const widget = document.querySelector("[data-display-settings]");
  if (!widget) return;

  const toggle = widget.querySelector(".display-settings-toggle");
  const panel = widget.querySelector(".display-settings-panel");
  const closeButton = widget.querySelector("[data-display-close]");
  const resetButton = widget.querySelector("[data-display-reset]");
  const status = widget.querySelector("[data-display-status]");
  const optionButtons = [...widget.querySelectorAll("[data-pref]")];

  if (!toggle || !panel) return;

  const labelFor = (key, value) => {
    if (key === "textSize") return { default: "Default", large: "Large", xlarge: "Largest" }[value];
    if (key === "contrast") return value === "high" ? "high contrast" : "default contrast";
    return value === "reduced" ? "reduced motion" : "default motion";
  };

  const syncControls = () => {
    optionButtons.forEach((button) => {
      const key = button.dataset.pref;
      button.setAttribute("aria-pressed", String(preferences[key] === button.dataset.value));
    });
  };

  const announce = (message) => {
    if (status) status.textContent = message;
  };

  const setPreference = (key, value) => {
    if (!VALID[key] || !VALID[key].includes(value)) return;
    preferences = { ...preferences, [key]: value };
    savePreferences(preferences);
    applyPreferences(preferences);
    syncControls();
    announce(`${key === "textSize" ? "Text size" : key === "contrast" ? "Contrast" : "Motion"} set to ${labelFor(key, value)}.`);
  };

  const setOpen = (open) => {
    toggle.setAttribute("aria-expanded", String(open));
    panel.hidden = !open;
    if (open) {
      syncControls();
      announce("");
      optionButtons[0]?.focus();
    }
  };

  toggle.addEventListener("click", () => {
    setOpen(toggle.getAttribute("aria-expanded") !== "true");
  });

  closeButton?.addEventListener("click", () => {
    setOpen(false);
    toggle.focus();
  });

  optionButtons.forEach((button) => {
    button.addEventListener("click", () => {
      setPreference(button.dataset.pref, button.dataset.value);
    });
  });

  resetButton?.addEventListener("click", () => {
    preferences = { ...DEFAULTS };
    savePreferences(preferences);
    applyPreferences(preferences);
    syncControls();
    announce("Display settings reset to defaults.");
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || toggle.getAttribute("aria-expanded") !== "true") return;
    setOpen(false);
    toggle.focus();
  });

  document.addEventListener("click", (event) => {
    if (toggle.getAttribute("aria-expanded") !== "true" || widget.contains(event.target)) return;
    setOpen(false);
  });

  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    preferences = readPreferences();
    applyPreferences(preferences);
    syncControls();
  });

  syncControls();
})();
