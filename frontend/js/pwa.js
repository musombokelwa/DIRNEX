(function (global) {
  "use strict";

  function isStandalone() {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true
    );
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(function () {});
    }
  }

  function sendSystemNotification(title, body) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    try {
      new Notification(title, {
        body: body || "",
        icon: "/assets/icons/icon-192.png",
        badge: "/assets/icons/icon-192.png"
      });
    } catch (e) {
      /* ignore */
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    registerServiceWorker();
  });

  global.DirnexPwa = {
    notify: sendSystemNotification,
    isStandalone: isStandalone
  };
})(window);
