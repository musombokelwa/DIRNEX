(function (global) {
  "use strict";

  var STORAGE_KEY = "dirnex_theme_preference";
  var VALID_MODES = ["light", "dark", "auto"];

  function getMediaQuery() {
    if (typeof global.matchMedia === "function") {
      return global.matchMedia("(prefers-color-scheme: dark)");
    }
    return null;
  }

  function getSystemTheme() {
    var mq = getMediaQuery();
    return mq && mq.matches ? "dark" : "light";
  }

  function getPreference() {
    try {
      var saved = global.localStorage.getItem(STORAGE_KEY);
      if (saved && VALID_MODES.indexOf(saved) !== -1) {
        return saved;
      }
    } catch (e) {
      /* ignore storage errors in restricted contexts */
    }
    return "auto";
  }

  function resolveTheme(mode) {
    if (mode === "light" || mode === "dark") {
      return mode;
    }
    return getSystemTheme();
  }

  function applyTheme(mode, withTransition) {
    var normalized = VALID_MODES.indexOf(mode) !== -1 ? mode : "auto";
    var resolved = resolveTheme(normalized);
    var root = document.documentElement;

    if (withTransition && root.classList) {
      root.classList.add("theme-transition");
      global.clearTimeout(applyTheme._t);
      applyTheme._t = global.setTimeout(function () {
        root.classList.remove("theme-transition");
      }, 360);
    }

    root.setAttribute("data-theme", resolved);
    root.setAttribute("data-theme-mode", normalized);
    syncAllWidgets(normalized, resolved);

    try {
      var evt = new CustomEvent("dirnex:theme-changed", {
        detail: { mode: normalized, resolved: resolved }
      });
      global.dispatchEvent(evt);
    } catch (e) {
      /* ignore */
    }

    return resolved;
  }

  function setTheme(mode) {
    var normalized = VALID_MODES.indexOf(mode) !== -1 ? mode : "auto";
    try {
      global.localStorage.setItem(STORAGE_KEY, normalized);
    } catch (e) {
      /* ignore */
    }
    return applyTheme(normalized, true);
  }

  function syncAllWidgets(mode, resolved) {
    if (!document.querySelectorAll) return;
    var buttons = document.querySelectorAll("[data-theme-option]");
    for (var i = 0; i < buttons.length; i++) {
      var btn = buttons[i];
      var opt = btn.getAttribute("data-theme-option");
      var active = opt === mode;
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      if (active) {
        btn.classList.add("is-active");
      } else {
        btn.classList.remove("is-active");
      }
    }

    var labels = document.querySelectorAll("[data-theme-status-label]");
    var modeText =
      mode === "auto"
        ? "Automatique (" + (resolved === "dark" ? "Sombre" : "Clair") + ")"
        : mode === "dark"
        ? "Sombre"
        : "Clair";
    for (var j = 0; j < labels.length; j++) {
      labels[j].textContent = modeText;
    }

    var sysLabels = document.querySelectorAll("[data-system-theme-label]");
    var sysText = getSystemTheme() === "dark" ? "Sombre" : "Clair";
    for (var k = 0; k < sysLabels.length; k++) {
      sysLabels[k].textContent = sysText;
    }
  }

  function buildPillHTML(options) {
    var compact = options && options.compact;
    var surface = options && options.surface;
    var cls = "theme-selector-pill" + (surface ? " surface-pill" : "");
    var btnCls = "theme-selector-btn" + (compact ? " icon-only" : "");

    return (
      '<div class="' + cls + '" role="group" aria-label="Sélecteur de thème">' +
        '<button type="button" class="' + btnCls + '" data-theme-option="light" aria-pressed="false" aria-label="Mode clair" title="Mode clair">' +
          '<i class="fa-solid fa-sun" aria-hidden="true"></i>' +
          (compact ? "" : "<span>Clair</span>") +
        "</button>" +
        '<button type="button" class="' + btnCls + '" data-theme-option="dark" aria-pressed="false" aria-label="Mode sombre" title="Mode sombre">' +
          '<i class="fa-solid fa-moon" aria-hidden="true"></i>' +
          (compact ? "" : "<span>Sombre</span>") +
        "</button>" +
        '<button type="button" class="' + btnCls + '" data-theme-option="auto" aria-pressed="false" aria-label="Mode automatique" title="Mode automatique (système)">' +
          '<i class="fa-solid fa-circle-half-stroke" aria-hidden="true"></i>' +
          (compact ? "" : "<span>Auto</span>") +
        "</button>" +
      "</div>"
    );
  }

  function buildCardsHTML() {
    var sys = getSystemTheme() === "dark" ? "Sombre" : "Clair";
    return (
      '<div class="theme-cards-grid" role="group" aria-label="Choix du thème de l\'application">' +
        '<button type="button" class="theme-choice-card" data-theme-option="light" aria-pressed="false">' +
          '<div class="theme-choice-head">' +
            '<span class="theme-choice-icon"><i class="fa-solid fa-sun"></i></span>' +
            '<span class="theme-choice-badge">Classique</span>' +
          "</div>" +
          "<strong>Mode clair</strong>" +
          '<span class="theme-choice-desc">Conserve intégralement l\'identité claire historique de DIRNEX (crème, bleu nuit et or).</span>' +
          '<div class="theme-swatch-bar">' +
            '<i style="background:#f6f3ee;border:1px solid #d0d5dd"></i>' +
            '<i style="background:#0d1b2a"></i>' +
            '<i style="background:#d4a64c"></i>' +
          "</div>" +
        "</button>" +
        '<button type="button" class="theme-choice-card" data-theme-option="dark" aria-pressed="false">' +
          '<div class="theme-choice-head">' +
            '<span class="theme-choice-icon"><i class="fa-solid fa-moon"></i></span>' +
            '<span class="theme-choice-badge">Premium</span>' +
          "</div>" +
          "<strong>Mode sombre</strong>" +
          '<span class="theme-choice-desc">Nouvelle direction artistique noire profonde, graphite et dorée pour le site et le Back-office.</span>' +
          '<div class="theme-swatch-bar">' +
            '<i style="background:#09090b;border:1px solid #2a2c35"></i>' +
            '<i style="background:#17181d"></i>' +
            '<i style="background:#e0b45c"></i>' +
          "</div>" +
        "</button>" +
        '<button type="button" class="theme-choice-card" data-theme-option="auto" aria-pressed="false">' +
          '<div class="theme-choice-head">' +
            '<span class="theme-choice-icon"><i class="fa-solid fa-desktop"></i></span>' +
            '<span class="theme-choice-badge">Système : <span data-system-theme-label>' + sys + "</span></span>" +
          "</div>" +
          "<strong>Automatique</strong>" +
          '<span class="theme-choice-desc">S\'adapte automatiquement aux préférences clair/sombre de votre appareil.</span>' +
          '<div class="theme-swatch-bar">' +
            '<i style="background:#f6f3ee;border:1px solid #d0d5dd"></i>' +
            '<i style="background:#09090b"></i>' +
            '<i style="background:#e0b45c"></i>' +
          "</div>" +
        "</button>" +
      "</div>"
    );
  }

  function bindClickHandlers(root) {
    var scope = root || document;
    var btns = scope.querySelectorAll("[data-theme-option]");
    for (var i = 0; i < btns.length; i++) {
      (function (btn) {
        if (btn.dataset.themeBound === "1") return;
        btn.dataset.themeBound = "1";
        btn.addEventListener("click", function () {
          setTheme(btn.getAttribute("data-theme-option"));
        });
      })(btns[i]);
    }
  }

  function mountAll() {
    var mounts = document.querySelectorAll("[data-theme-mount]");
    for (var i = 0; i < mounts.length; i++) {
      var el = mounts[i];
      var variant = el.getAttribute("data-theme-mount") || "pill";
      var surface = el.getAttribute("data-theme-surface") === "true";
      if (variant === "cards") {
        el.innerHTML = buildCardsHTML();
      } else if (variant === "compact") {
        el.innerHTML = buildPillHTML({ compact: true, surface: surface });
      } else {
        el.innerHTML = buildPillHTML({ compact: false, surface: surface });
      }
      bindClickHandlers(el);
    }
    bindClickHandlers(document);
    var pref = getPreference();
    syncAllWidgets(pref, resolveTheme(pref));
  }

  // Apply immediately in <head> before paint to avoid flash
  var initialMode = getPreference();
  applyTheme(initialMode, false);

  // Listen to OS system preference changes when in auto mode
  var mq = getMediaQuery();
  if (mq) {
    var onMediaChange = function () {
      if (getPreference() === "auto") {
        applyTheme("auto", true);
      } else {
        syncAllWidgets(getPreference(), resolveTheme(getPreference()));
      }
    };
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onMediaChange);
    } else if (typeof mq.addListener === "function") {
      mq.addListener(onMediaChange);
    }
  }

  // Sync across tabs/windows
  global.addEventListener("storage", function (e) {
    if (e.key === STORAGE_KEY) {
      applyTheme(getPreference(), true);
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountAll);
  } else {
    mountAll();
  }

  global.DirnexTheme = {
    STORAGE_KEY: STORAGE_KEY,
    getPreference: getPreference,
    getResolvedTheme: function () {
      return resolveTheme(getPreference());
    },
    getSystemTheme: getSystemTheme,
    setTheme: setTheme,
    mountAll: mountAll
  };
})(window);
