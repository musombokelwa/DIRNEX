(function () {
  "use strict";

  if (window.location.protocol === "http:" || window.location.protocol === "https:") {
    var curAdminPath = window.location.pathname || "/";
    var cleanAdminPath = curAdminPath.indexOf("/frontend/") === 0 ? curAdminPath.slice("/frontend".length) : curAdminPath;
    if (cleanAdminPath === "/admin.html") cleanAdminPath = "/admin";
    if (cleanAdminPath !== curAdminPath && window.history && typeof window.history.replaceState === "function") {
      window.history.replaceState(null, "", cleanAdminPath + window.location.search + window.location.hash);
    }
  }

  var currentView = "dashboard";
  var currentPeriod = "month";
  var currentCmsPage = "home";
  var currentQuoteFilter = "Tous";
  var currentSearch = "";
  var currentUser = null;
  var selectedQuoteId = null;
  var livePollTimer = null;
  var lastSeenQuoteCount = null;
  var lastDashboardSnapshot = "";
  var editingIds = {
    services: null,
    realisations: null,
    actualites: null,
    team: null,
    testimonials: null,
    users: null
  };

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function buildImageField(idPrefix, label, currentVal, gallery, extraAttrs) {
    var val = currentVal || (gallery && gallery[0] ? gallery[0].file : "");
    var opts = (gallery || []).map(function (g) {
      return '<option value="' + esc(g.file) + '" ' + (val === g.file ? "selected" : "") + ">" + esc(g.label) + "</option>";
    }).join("");
    return (
      '<div class="form-group" data-img-field-wrap="' + esc(idPrefix) + '">' +
      '<label for="' + esc(idPrefix) + '">' + esc(label) + "</label>" +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px;">' +
      '<select id="' + esc(idPrefix) + '_sel" style="flex:1;min-width:160px;">' +
      '<option value="">-- Choisir dans la galerie --</option>' + opts + "</select>" +
      '<label class="btn btn-outline btn-sm" style="cursor:pointer;margin:0;white-space:nowrap;">' +
      '<i class="fa-solid fa-upload"></i> Importer une image' +
      '<input id="' + esc(idPrefix) + '_file" type="file" accept="image/*" style="display:none;"></label>' +
      '<img id="' + esc(idPrefix) + '_prev" src="' + esc(val) + '" alt="Aperçu" style="width:48px;height:36px;object-fit:cover;border-radius:6px;border:1px solid var(--border-color);' + (val ? "" : "display:none;") + '">' +
      "</div>" +
      '<input id="' + esc(idPrefix) + '" ' + (extraAttrs || "") + ' type="text" value="' + esc(val) + '" placeholder="assets/images/... ou https://...">' +
      "</div>"
    );
  }

  function bindImageFields(root) {
    root.querySelectorAll("[data-img-field-wrap]").forEach(function (wrap) {
      var idPrefix = wrap.getAttribute("data-img-field-wrap");
      var sel = document.getElementById(idPrefix + "_sel");
      var inp = document.getElementById(idPrefix);
      var fileInp = document.getElementById(idPrefix + "_file");
      var prev = document.getElementById(idPrefix + "_prev");
      if (!inp) return;

      var syncPreview = function (url) {
        if (!prev) return;
        if (url) {
          prev.src = url;
          prev.style.display = "inline-block";
        } else {
          prev.style.display = "none";
        }
      };

      if (sel) {
        sel.addEventListener("change", function () {
          if (sel.value) {
            inp.value = sel.value;
            syncPreview(sel.value);
          }
        });
      }
      inp.addEventListener("input", function () { syncPreview(inp.value.trim()); });

      if (fileInp) {
        fileInp.addEventListener("change", function () {
          var f = fileInp.files && fileInp.files[0];
          if (!f) return;
          var reader = new FileReader();
          reader.onload = async function () {
            try {
              var res = await window.DirnexApi.addGalleryItem({
                label: f.name.replace(/\.[^.]+$/, "") || "Image DIRNEX",
                filename: f.name,
                dataUrl: reader.result
              });
              var gallery = (res && res.gallery) || [];
              var addedItem = (res && res.added) || gallery[gallery.length - 1];
              if (addedItem && addedItem.file) {
                inp.value = addedItem.file;
                syncPreview(addedItem.file);
                if (sel) {
                  var opt = document.createElement("option");
                  opt.value = addedItem.file;
                  opt.textContent = addedItem.label || addedItem.file;
                  opt.selected = true;
                  sel.appendChild(opt);
                }
              }
              showToast("Image importée et sélectionnée");
            } catch (err) {
              handleApiError(err);
            }
          };
          reader.readAsDataURL(f);
        });
      }
    });
  }

  function showToast(msg) {
    var toast = document.getElementById("adminToast");
    var text = document.getElementById("adminToastText");
    if (!toast || !text) return;
    text.textContent = msg;
    toast.hidden = false;
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(function () {
      toast.hidden = true;
    }, 2800);
  }

  function askConfirm(title, message, confirmLabel) {
    return new Promise(function (resolve) {
      var overlay = document.createElement("div");
      overlay.style.cssText =
        "position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,0.62);display:flex;align-items:center;justify-content:center;padding:16px;";
      overlay.innerHTML =
        '<div role="dialog" aria-modal="true" style="max-width:420px;width:100%;background:var(--surface-card);color:var(--text-primary);border:1px solid var(--border-color);border-radius:14px;padding:22px;box-shadow:0 20px 50px rgba(0,0,0,0.4);">' +
        '<h3 style="margin:0 0 8px;color:var(--text-heading);font-size:1.08rem;">' + esc(title) + "</h3>" +
        '<p style="margin:0 0 18px;color:var(--text-secondary);font-size:0.9rem;line-height:1.5;">' + esc(message) + "</p>" +
        '<div style="display:flex;justify-content:flex-end;gap:10px;">' +
        '<button type="button" class="btn btn-outline btn-sm" id="modalCancelBtn">Annuler</button>' +
        '<button type="button" class="btn btn-danger btn-sm" id="modalConfirmBtn">' + esc(confirmLabel || "Confirmer") + "</button>" +
        "</div></div>";
      document.body.appendChild(overlay);
      var close = function (val) {
        document.removeEventListener("keydown", onKey);
        overlay.remove();
        resolve(val);
      };
      var onKey = function (e) { if (e.key === "Escape") close(false); };
      document.addEventListener("keydown", onKey);
      overlay.querySelector("#modalCancelBtn").addEventListener("click", function () { close(false); });
      overlay.querySelector("#modalConfirmBtn").addEventListener("click", function () { close(true); });
      overlay.addEventListener("click", function (e) { if (e.target === overlay) close(false); });
    });
  }

  function openPasswordModal() {
    var overlay = document.createElement("div");
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,0.62);display:flex;align-items:center;justify-content:center;padding:16px;";
    overlay.innerHTML =
      '<div role="dialog" aria-modal="true" style="max-width:420px;width:100%;background:var(--surface-card);color:var(--text-primary);border:1px solid var(--border-color);border-radius:14px;padding:22px;box-shadow:0 20px 50px rgba(0,0,0,0.4);">' +
      '<h3 style="margin:0 0 12px;color:var(--text-heading);font-size:1.08rem;"><i class="fa-solid fa-key"></i> Changer mon mot de passe</h3>' +
      '<form id="changePwForm">' +
      '<div class="form-group"><label for="cpCurrent">Mot de passe actuel</label><input id="cpCurrent" type="password" required></div>' +
      '<div class="form-group"><label for="cpNew">Nouveau mot de passe (min. 6 caractères)</label><input id="cpNew" type="password" minlength="6" required></div>' +
      '<div class="form-group"><label for="cpConfirm">Confirmer le nouveau mot de passe</label><input id="cpConfirm" type="password" minlength="6" required></div>' +
      '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">' +
      '<button type="button" class="btn btn-outline btn-sm" id="cpCancelBtn">Annuler</button>' +
      '<button type="submit" class="btn btn-primary btn-sm">Enregistrer</button>' +
      "</div></form></div>";
    document.body.appendChild(overlay);
    var close = function () { overlay.remove(); };
    overlay.querySelector("#cpCancelBtn").addEventListener("click", close);
    overlay.addEventListener("click", function (e) { if (e.target === overlay) close(); });
    overlay.querySelector("#changePwForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var cur = overlay.querySelector("#cpCurrent").value;
      var nw = overlay.querySelector("#cpNew").value;
      var cf = overlay.querySelector("#cpConfirm").value;
      if (nw !== cf) {
        showToast("Les deux mots de passe ne correspondent pas.");
        return;
      }
      try {
        await window.DirnexApi.changePassword(cur, nw);
        showToast("Mot de passe mis à jour");
        close();
      } catch (err) { handleApiError(err); }
    });
  }

  function statusClass(status) {
    if (status === "Nouveau" || status === "Publiée" || status === "Livré" || status === "Actif") {
      return "status-new";
    }
    if (status === "En cours") return "status-progress";
    if (status === "Traité" || status === "Terminé") return "status-done";
    return "status-error";
  }

  function applyUserHeader(user) {
    if (!user) return;
    var nameEl = document.getElementById("profileNameLabel");
    var roleEl = document.getElementById("profileRoleLabel");
    if (nameEl) nameEl.textContent = user.name || "Administrateur";
    if (roleEl) roleEl.textContent = user.role || "Session active";
  }

  function stopLivePolling() {
    if (livePollTimer) {
      window.clearInterval(livePollTimer);
      livePollTimer = null;
    }
  }

  function startLivePolling() {
    stopLivePolling();
    livePollTimer = window.setInterval(async function () {
      if (!currentUser || document.hidden || !window.DirnexApi) return;
      try {
        var data = await window.DirnexApi.adminBootstrap();
        var currentQuoteCount = (data.quotes || []).length;
        if (lastSeenQuoteCount !== null && currentQuoteCount > lastSeenQuoteCount && window.DirnexPwa) {
          var newest = data.quotes[0];
          window.DirnexPwa.notify(
            "Nouvelle demande DIRNEX",
            (newest ? newest.client + " — " + newest.service : "Un client vient d'envoyer un message.")
          );
        }
        lastSeenQuoteCount = currentQuoteCount;
        updateBadges(data);
        if (currentView === "dashboard") {
          var activeEl = document.activeElement;
          if (activeEl && activeEl.id === "dashPeriodSelect") return;
          var snap = JSON.stringify({
            p: currentPeriod,
            a: data.analytics || {},
            q: (data.quotes || []).slice(0, 5),
            qc: currentQuoteCount
          });
          if (snap === lastDashboardSnapshot) return;
          lastDashboardSnapshot = snap;
          var root = document.getElementById("adminViewRoot");
          if (root) renderDashboard(data, root);
        }
      } catch (err) {
        if (err && err.status === 401) {
          stopLivePolling();
          showLoginScreen();
        }
      }
    }, 3000);
  }

  function showLoginScreen() {
    stopLivePolling();
    currentUser = null;
    var loginScreen = document.getElementById("loginScreen");
    var adminShell = document.getElementById("adminShell");
    if (loginScreen) loginScreen.hidden = false;
    if (adminShell) adminShell.hidden = true;
  }

  function showAdminShell(user) {
    currentUser = user || currentUser;
    applyUserHeader(currentUser);
    var loginScreen = document.getElementById("loginScreen");
    var adminShell = document.getElementById("adminShell");
    if (loginScreen) loginScreen.hidden = true;
    if (adminShell) adminShell.hidden = false;
    renderCurrentView();
    startLivePolling();
  }

  function handleApiError(err) {
    if (err && err.status === 401) {
      showLoginScreen();
      showToast("Session expirée. Veuillez vous reconnecter.");
      return;
    }
    showToast((err && err.message) || "Erreur serveur");
  }

  function buildActivityChartSVG(period, analytics) {
    var charts = (analytics && analytics.charts) || {};
    var fallbackLabels = period === "year"
      ? ["Jan.", "Fév.", "Mars", "Avr.", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc."]
      : ["J-6", "J-5", "J-4", "J-3", "J-2", "Hier", "Auj."];
    var src = charts[period] || {
      labels: fallbackLabels,
      values: fallbackLabels.map(function () { return 0; })
    };
    var labels = src.labels && src.labels.length ? src.labels : fallbackLabels;
    var values = src.values && src.values.length ? src.values : labels.map(function () { return 0; });
    var rawMax = Math.max.apply(null, values);
    var maxVal = Math.max(5, Math.ceil(rawMax * 1.2));

    var w = 640, h = 210, padL = 50, padR = 18, padT = 18, padB = 34;
    var plotW = w - padL - padR, plotH = h - padT - padB;
    var denom = Math.max(1, values.length - 1);

    var points = values.map(function (v, idx) {
      return {
        x: (padL + (idx / denom) * plotW).toFixed(1),
        y: (padT + plotH - (v / maxVal) * plotH).toFixed(1),
        val: v,
        label: labels[idx] || ""
      };
    });

    var linePath = points.map(function (p, i) { return (i === 0 ? "M " : "L ") + p.x + " " + p.y; }).join(" ");
    var areaPath = linePath + " L " + points[points.length - 1].x + " " + (padT + plotH) + " L " + points[0].x + " " + (padT + plotH) + " Z";

    var gridRows = [0, 0.25, 0.5, 0.75, 1].map(function (ratio) {
      var y = (padT + plotH - ratio * plotH).toFixed(1);
      var labelVal = Math.round(ratio * maxVal).toLocaleString("fr-FR");
      return (
        '<line x1="' + padL + '" y1="' + y + '" x2="' + (w - padR) + '" y2="' + y + '" stroke="var(--chart-grid)" stroke-width="1" />' +
        '<text x="' + (padL - 8) + '" y="' + (Number(y) + 4) + '" text-anchor="end" font-size="10" fill="var(--text-muted)">' + labelVal + "</text>"
      );
    }).join("");

    var xLabels = points.map(function (p) {
      return '<text x="' + p.x + '" y="' + (h - 10) + '" text-anchor="middle" font-size="10" fill="var(--text-muted)">' + esc(p.label) + "</text>";
    }).join("");

    var dots = points.map(function (p) {
      return '<circle cx="' + p.x + '" cy="' + p.y + '" r="4" fill="var(--chart-point)" stroke="var(--surface-card)" stroke-width="2"><title>' + esc(p.label + " : " + p.val.toLocaleString("fr-FR") + " visite(s)") + "</title></circle>";
    }).join("");

    return (
      '<svg viewBox="0 0 ' + w + " " + h + '" role="img" aria-label="Graphique d\'activité du site en temps réel">' +
      '<defs><linearGradient id="dirnexChartArea" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="var(--chart-area-start)" /><stop offset="100%" stop-color="var(--chart-area-end)" />' +
      "</linearGradient></defs>" + gridRows + '<path d="' + areaPath + '" fill="url(#dirnexChartArea)" />' +
      '<path d="' + linePath + '" fill="none" stroke="var(--chart-line)" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" />' +
      dots + xLabels + "</svg>"
    );
  }

  function renderPreviewBox(pageId, pageData) {
    var title = pageData.heroTitle || "";
    var sub = pageData.heroSubtitle || pageData.aboutHeading || pageData.introHeading || pageData.infoHeading || "";
    var bgImg = pageData.heroImage || "assets/images/6.jpg";
    return (
      '<div class="cms-preview-frame">' +
      '<div class="cms-preview-nav"><strong><span style="color:var(--color-brand-primary)">D</span>IRNEX</strong><span style="opacity:0.8;">' + esc(pageId.toUpperCase()) + "</span></div>" +
      '<div class="cms-preview-hero" style="background-image: var(--bg-hero-overlay), url(\'' + esc(bgImg) + '\');">' +
      '<h4 id="cmsPreviewTitle">' + esc(title) + "</h4>" +
      '<p id="cmsPreviewSub">' + esc(sub) + "</p>" +
      "</div></div>"
    );
  }

  function updateBadges(data) {
    var pendingQuotes = (data.quotes || []).filter(function (q) { return q.status === "Nouveau" || q.status === "En cours"; }).length;
    var unreadNotifs = (data.notifications || []).filter(function (n) { return !n.read; }).length;
    var qBadge = document.getElementById("sidebarQuotesBadge");
    var nBadge = document.getElementById("sidebarNotifBadge");
    var trBadge = document.getElementById("sidebarTrashBadge");
    var tDot = document.getElementById("topbarNotifDot");

    if (qBadge) qBadge.textContent = String(pendingQuotes);
    if (nBadge) nBadge.textContent = String(unreadNotifs);
    if (trBadge) trBadge.textContent = String((data.trash || []).length);
    if (tDot) {
      tDot.textContent = String(unreadNotifs);
      tDot.style.display = unreadNotifs > 0 ? "inline-block" : "none";
    }

    var popList = document.getElementById("notifPopoverList");
    if (popList) {
      var list = data.notifications || [];
      popList.innerHTML = list.length ? list.slice(0, 4).map(function (n) {
        return '<div style="padding:8px 6px;border-bottom:1px solid var(--border-color);font-size:0.82rem;"><strong style="display:block;color:var(--text-heading);">' + (n.read ? "" : '<span style="color:var(--color-brand-primary)">● </span>') + esc(n.title) + '</strong><span style="color:var(--text-secondary);">' + esc(n.detail) + '</span><div style="color:var(--text-muted);font-size:0.74rem;margin-top:2px;">' + esc(n.time) + "</div></div>";
      }).join("") : '<div style="padding:12px 8px;color:var(--text-muted);font-size:0.84rem;text-align:center;">Aucune notification pour le moment.</div>';
    }
  }

  function renderDashboard(data, root) {
    var analytics = data.analytics || {};
    var periodStats = (analytics.byPeriod && analytics.byPeriod[currentPeriod]) || { visits: 0, unique: 0 };
    var visits = Number(periodStats.visits || 0);
    var uniqueVisitors = Number(periodStats.unique || 0);
    var todayVisits = Number(analytics.today || 0);
    var totalAllVisits = Number(analytics.total || 0);

    var quotes = data.quotes || [];
    var totalQuotes = quotes.length;
    var pendingMsgs = quotes.filter(function (q) { return q.status === "Nouveau"; }).length;
    var latestQuotes = quotes.slice(0, 5);
    lastSeenQuoteCount = totalQuotes;
    lastDashboardSnapshot = JSON.stringify({
      p: currentPeriod,
      a: analytics,
      q: latestQuotes,
      qc: totalQuotes
    });

    root.innerHTML =
      '<div class="view-header"><div><h2>Vue d\'ensemble</h2><p>Suivi en temps réel des visites et demandes DIRNEX.</p></div>' +
      '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
      '<span class="status-badge status-new" title="Mise à jour automatique toutes les 3 secondes">● Temps réel</span>' +
      '<select id="dashPeriodSelect" class="form-control" style="width:auto;min-width:190px;" aria-label="Période">' +
      '<option value="month" ' + (currentPeriod === "month" ? "selected" : "") + ">Ce mois-ci</option>" +
      '<option value="days30" ' + (currentPeriod === "days30" ? "selected" : "") + ">30 derniers jours</option>" +
      '<option value="year" ' + (currentPeriod === "year" ? "selected" : "") + ">Cette année</option></select></div></div>" +
      '<div class="kpi-grid">' +
      '<div class="kpi-card"><div class="kpi-top"><span class="kpi-icon"><i class="fa-solid fa-eye"></i></span></div><span class="kpi-label">Visites du site</span><div class="kpi-bottom"><span class="kpi-value" id="kpiVisits">' + visits.toLocaleString("fr-FR") + '</span><span class="kpi-delta up">Aujourd\'hui : ' + todayVisits.toLocaleString("fr-FR") + '</span></div></div>' +
      '<div class="kpi-card"><div class="kpi-top"><span class="kpi-icon"><i class="fa-solid fa-users"></i></span></div><span class="kpi-label">Visiteurs uniques</span><div class="kpi-bottom"><span class="kpi-value" id="kpiUnique">' + uniqueVisitors.toLocaleString("fr-FR") + '</span><span class="kpi-delta up">Total : ' + totalAllVisits.toLocaleString("fr-FR") + '</span></div></div>' +
      '<div class="kpi-card"><div class="kpi-top"><span class="kpi-icon"><i class="fa-solid fa-file-invoice"></i></span></div><span class="kpi-label">Demandes & messages</span><div class="kpi-bottom"><span class="kpi-value" id="kpiQuotes">' + totalQuotes.toLocaleString("fr-FR") + '</span><span class="kpi-delta up">Total reçu</span></div></div>' +
      '<div class="kpi-card"><div class="kpi-top"><span class="kpi-icon"><i class="fa-solid fa-envelope"></i></span></div><span class="kpi-label">Nouvelles demandes</span><div class="kpi-bottom"><span class="kpi-value" id="kpiPending">' + pendingMsgs.toLocaleString("fr-FR") + '</span><span class="kpi-delta up">● Temps réel</span></div></div>' +
      "</div>" +
      '<div class="dash-grid-2-1">' +
      '<div class="admin-card" style="margin-bottom:0;"><div class="admin-card-head"><div><h3>Activité du site</h3><span class="admin-card-sub">Visites réelles enregistrées sur la période sélectionnée</span></div></div><div class="chart-wrap">' + buildActivityChartSVG(currentPeriod, analytics) + "</div></div>" +
      '<div class="admin-card" style="margin-bottom:0;"><div class="admin-card-head"><h3>Gestion rapide du site</h3></div><div class="quick-actions-grid">' +
      '<button type="button" class="quick-action-btn" data-jump="cms"><i class="fa-solid fa-pen"></i>Modifier toutes les pages</button>' +
      '<button type="button" class="quick-action-btn" data-jump="realisations"><i class="fa-solid fa-plus"></i>Gérer les réalisations</button>' +
      '<button type="button" class="quick-action-btn" data-jump="services"><i class="fa-solid fa-briefcase"></i>Gérer les services</button>' +
      '<button type="button" class="quick-action-btn" data-jump="actualites"><i class="fa-solid fa-bullhorn"></i>Gérer les actualités</button>' +
      "</div></div></div>" +
      '<div class="admin-card"><div class="admin-card-head"><h3>Dernières demandes reçues</h3><button type="button" class="btn btn-outline btn-sm" data-jump="quotes">Voir toutes <i class="fa-solid fa-arrow-right"></i></button></div>' +
      '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Client</th><th>Type / Service</th><th>Date</th><th>Statut</th></tr></thead><tbody>' +
      (latestQuotes.length ? latestQuotes.map(function (q) {
        return '<tr style="cursor:pointer;" data-dash-open-quote="' + esc(q.id) + '"><td><strong>' + esc(q.client) + "</strong></td><td>" + esc(q.service) + "</td><td>" + esc(q.date) + '</td><td><span class="status-badge ' + statusClass(q.status) + '">' + esc(q.status) + "</span></td></tr>";
      }).join("") : '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:18px;">Aucune demande reçue pour le moment.</td></tr>') +
      "</tbody></table></div></div>";

    root.querySelectorAll("[data-dash-open-quote]").forEach(function (tr) {
      tr.addEventListener("click", function () {
        selectedQuoteId = tr.getAttribute("data-dash-open-quote");
        navigateTo("quotes");
      });
    });

    var periodSelect = document.getElementById("dashPeriodSelect");
    if (periodSelect) {
      periodSelect.addEventListener("change", function () {
        currentPeriod = periodSelect.value;
        renderCurrentView();
      });
    }
    root.querySelectorAll("[data-jump]").forEach(function (btn) {
      btn.addEventListener("click", function () { navigateTo(btn.getAttribute("data-jump")); });
    });
  }

  function renderPages(data, root) {
    var qLower = currentSearch.toLowerCase();
    var pages = (data.pages || []).filter(function (p) {
      return !qLower || (p.title || "").toLowerCase().includes(qLower) || (p.slug || "").toLowerCase().includes(qLower);
    });
    root.innerHTML =
      '<div class="view-header"><div><h2>Gestion des pages</h2><p>Toutes les pages publiques sont modifiables depuis l\'éditeur CMS serveur.</p></div></div>' +
      '<div class="admin-card"><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Page</th><th>Fichier</th><th>Statut</th><th>Dernière modification</th><th>Actions</th></tr></thead><tbody>' +
      pages.map(function (p) {
        var nextStatus = p.status === "Publiée" ? "Brouillon" : "Publiée";
        return "<tr><td><strong>" + esc(p.title) + "</strong></td><td><code>" + esc(p.slug) + '</code></td><td><span class="status-badge ' + statusClass(p.status) + '">' + esc(p.status) + "</span></td><td>" + esc(p.updatedAt) + '</td><td style="display:flex;gap:8px;flex-wrap:wrap;"><a class="btn btn-outline btn-sm" href="' + esc(p.slug) + '" target="_blank"><i class="fa-solid fa-eye"></i> Voir</a><button type="button" class="btn btn-outline btn-sm" data-toggle-page="' + esc(p.id) + '" data-next-status="' + esc(nextStatus) + '">' + (p.status === "Publiée" ? "Brouillon" : "Publier") + '</button><button type="button" class="btn btn-primary btn-sm" data-edit-page="' + esc(p.id) + '"><i class="fa-solid fa-pen"></i> Éditer le contenu</button></td></tr>';
      }).join("") + "</tbody></table></div></div>";

    root.querySelectorAll("[data-toggle-page]").forEach(function (b) {
      b.addEventListener("click", async function () {
        try {
          await window.DirnexApi.updatePage(b.getAttribute("data-toggle-page"), { status: b.getAttribute("data-next-status") });
          showToast("Statut de la page mis à jour");
          renderCurrentView();
        } catch (err) { handleApiError(err); }
      });
    });
    root.querySelectorAll("[data-edit-page]").forEach(function (b) {
      b.addEventListener("click", function () {
        currentCmsPage = b.getAttribute("data-edit-page") || "home";
        navigateTo("cms");
      });
    });
  }

  function renderCMS(data, root) {
    var pagesList = [
      { id: "home", label: "Accueil", icon: "fa-house" },
      { id: "about", label: "À propos", icon: "fa-circle-info" },
      { id: "services", label: "Services", icon: "fa-briefcase" },
      { id: "realisations", label: "Réalisations", icon: "fa-building" },
      { id: "methode", label: "Notre méthode", icon: "fa-list-check" },
      { id: "actualites", label: "Actualités", icon: "fa-newspaper" },
      { id: "contact", label: "Contact & Devis", icon: "fa-envelope-open-text" }
    ];

    var fields = (data.cmsSchema && data.cmsSchema[currentCmsPage]) || [];
    var pageData = (data.cms && data.cms[currentCmsPage]) || {};

    var formFieldsHtml = fields.map(function (f) {
      var inputId = "cmsField_" + f.key;
      var isCustom = f.key.indexOf("custom_") === 0;
      var delBtn = isCustom
        ? ' <button type="button" class="btn btn-danger btn-sm" style="margin-left:8px;padding:2px 8px;" data-del-cms-block="' + esc(f.key) + '" title="Supprimer ce bloc"><i class="fa-solid fa-trash-can"></i></button>'
        : "";
      if (f.type === "textarea") {
        return '<div class="form-group"><label for="' + esc(inputId) + '">' + esc(f.label) + delBtn + '</label><textarea id="' + esc(inputId) + '" data-cms-key="' + esc(f.key) + '" rows="3">' + esc(f.value) + "</textarea></div>";
      }
      if (f.type === "image") {
        return buildImageField(inputId, f.label + (isCustom ? " (bloc ajouté)" : ""), f.value, data.gallery, 'data-cms-key="' + esc(f.key) + '"') +
          (isCustom ? '<div style="margin:-8px 0 12px;"><button type="button" class="btn btn-danger btn-sm" data-del-cms-block="' + esc(f.key) + '"><i class="fa-solid fa-trash-can"></i> Supprimer ce bloc image</button></div>' : "");
      }
      return '<div class="form-group"><label for="' + esc(inputId) + '">' + esc(f.label) + delBtn + '</label><input id="' + esc(inputId) + '" data-cms-key="' + esc(f.key) + '" type="text" value="' + esc(f.value) + '"></div>';
    }).join("");

    var currentPageObj = (data.pages || []).find(function (p) { return p.id === currentCmsPage; });
    var targetSlug = currentPageObj ? currentPageObj.slug : "index.html";

    root.innerHTML =
      '<div class="view-header"><div><h2>Éditeur CMS Universel — Toutes les pages</h2><p>Modifiez tout le contenu existant ou ajoutez de nouveaux blocs de texte et images sur cette page.</p></div>' +
      '<a href="' + esc(targetSlug) + '" target="_blank" class="btn btn-outline"><i class="fa-solid fa-up-right-from-square"></i> Voir la page</a></div>' +
      '<div class="admin-card"><div class="cms-layout">' +
      '<div class="cms-sections-nav">' +
      pagesList.map(function (p) {
        return '<button type="button" class="cms-sec-btn ' + (currentCmsPage === p.id ? "active" : "") + '" data-cms-page="' + p.id + '"><i class="fa-solid ' + p.icon + '"></i> ' + esc(p.label) + "</button>";
      }).join("") + "</div>" +
      '<form id="cmsFullForm">' + formFieldsHtml +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px;"><button type="submit" class="btn btn-primary"><i class="fa-solid fa-floppy-disk"></i> Enregistrer sur le serveur</button></div></form>' +
      '<div><span class="popover-label">Aperçu (' + (window.DirnexTheme.getResolvedTheme() === "dark" ? "Mode sombre" : "Mode clair") + ")</span>" + renderPreviewBox(currentCmsPage, pageData) + "</div>" +
      "</div></div>" +
      '<div class="admin-card"><div class="admin-card-head"><div><h3><i class="fa-solid fa-plus-circle"></i> Ajouter un nouveau contenu ou une image sur cette page</h3><span class="admin-card-sub">Le bloc ajouté apparaîtra automatiquement sur la page publique sélectionnée.</span></div></div>' +
      '<form id="addCmsBlockForm" class="form-grid-2">' +
      '<div class="form-group"><label for="newCmsType">Type de bloc</label><select id="newCmsType"><option value="text">Titre / Texte court</option><option value="textarea">Paragraphe / Description</option><option value="image">Image / Photographie</option></select></div>' +
      '<div class="form-group"><label for="newCmsLabel">Titre / Libellé du bloc</label><input id="newCmsLabel" type="text" placeholder="Ex: Nouvelle réalisation ou annonce" required></div>' +
      '<div id="newCmsValueWrap" class="form-group" style="grid-column:1 / -1;"><label for="newCmsValue">Contenu</label><textarea id="newCmsValue" rows="2" placeholder="Saisissez le texte à afficher..." required></textarea></div>' +
      '<div id="newCmsImageWrap" style="grid-column:1 / -1;display:none;">' + buildImageField("newCmsImg", "Choisir, importer ou saisir l'URL de l'image", "", data.gallery, "") + "</div>" +
      '<div style="grid-column:1 / -1;"><button type="submit" class="btn btn-primary"><i class="fa-solid fa-plus"></i> Ajouter sur la page</button></div>' +
      "</form></div>";

    bindImageFields(root);

    var newTypeSel = document.getElementById("newCmsType");
    var valWrap = document.getElementById("newCmsValueWrap");
    var valInput = document.getElementById("newCmsValue");
    var imgWrap = document.getElementById("newCmsImageWrap");
    if (newTypeSel) {
      newTypeSel.addEventListener("change", function () {
        var isImg = newTypeSel.value === "image";
        valWrap.style.display = isImg ? "none" : "block";
        valInput.required = !isImg;
        imgWrap.style.display = isImg ? "block" : "none";
      });
    }

    document.getElementById("addCmsBlockForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var bType = newTypeSel.value;
      var bLabel = document.getElementById("newCmsLabel").value.trim();
      var bVal = bType === "image" ? document.getElementById("newCmsImg").value.trim() : valInput.value.trim();
      try {
        await window.DirnexApi.addCmsBlock(currentCmsPage, { type: bType, label: bLabel, value: bVal });
        showToast("Nouveau bloc ajouté sur la page");
        renderCurrentView();
      } catch (err) {
        handleApiError(err);
      }
    });

    root.querySelectorAll("[data-del-cms-block]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        try {
          await window.DirnexApi.deleteCmsBlock(currentCmsPage, btn.getAttribute("data-del-cms-block"));
          showToast("Bloc supprimé");
          renderCurrentView();
        } catch (err) {
          handleApiError(err);
        }
      });
    });

    root.querySelectorAll("[data-cms-page]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        currentCmsPage = btn.getAttribute("data-cms-page");
        renderCurrentView();
      });
    });

    var titleInput = root.querySelector('[data-cms-key="heroTitle"]');
    if (titleInput) {
      titleInput.addEventListener("input", function () {
        var el = document.getElementById("cmsPreviewTitle");
        if (el) el.textContent = titleInput.value;
      });
    }
    var subInput = root.querySelector('[data-cms-key="heroSubtitle"], [data-cms-key="aboutHeading"], [data-cms-key="introHeading"], [data-cms-key="infoHeading"]');
    if (subInput) {
      subInput.addEventListener("input", function () {
        var el = document.getElementById("cmsPreviewSub");
        if (el) el.textContent = subInput.value;
      });
    }
    var imgInput = root.querySelector('[data-cms-key="heroImage"]');
    if (imgInput) {
      var syncHeroBg = function () {
        var heroEl = root.querySelector(".cms-preview-hero");
        if (heroEl && imgInput.value.trim()) {
          heroEl.style.backgroundImage = "var(--bg-hero-overlay), url('" + imgInput.value.trim() + "')";
        }
      };
      imgInput.addEventListener("input", syncHeroBg);
      var imgSel = document.getElementById("cmsField_heroImage_sel");
      if (imgSel) imgSel.addEventListener("change", syncHeroBg);
    }

    document.getElementById("cmsFullForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var payload = {};
      root.querySelectorAll("[data-cms-key]").forEach(function (el) {
        payload[el.getAttribute("data-cms-key")] = el.value.trim();
      });
      try {
        await window.DirnexApi.updateCmsPage(currentCmsPage, payload);
        showToast("Contenu enregistré sur le serveur");
        renderCurrentView();
      } catch (err) {
        handleApiError(err);
      }
    });
  }

  function renderServices(data, root) {
    var editing = editingIds.services ? data.services.find(function (s) { return s.id === editingIds.services; }) : null;
    var qLower = currentSearch.toLowerCase();
    var items = (data.services || []).filter(function (s) {
      return !qLower || (s.title || "").toLowerCase().includes(qLower) || (s.category || "").toLowerCase().includes(qLower) || (s.description || "").toLowerCase().includes(qLower);
    });

    root.innerHTML =
      '<div class="view-header"><div><h2>Gestion des services</h2><p>Ajoutez, modifiez, masquez ou supprimez les services affichés sur le site.</p></div></div>' +
      '<div class="admin-card"><form id="serviceForm" class="form-grid-2" style="margin-bottom:18px;">' +
      '<div class="form-group"><label for="srvTitle">Nom du service</label><input id="srvTitle" type="text" value="' + esc(editing ? editing.title : "") + '" placeholder="Ex: Charpente métallique" required></div>' +
      '<div class="form-group"><label for="srvCat">Catégorie</label><input id="srvCat" type="text" value="' + esc(editing ? editing.category : "") + '" placeholder="Ex: Gros œuvre" required></div>' +
      buildImageField("srvImg", "Photographie (Galerie, URL ou importer)", editing ? editing.image : "", data.gallery, "") +
      '<div class="form-group"><label for="srvIcon">Icône FontAwesome</label><input id="srvIcon" type="text" value="' + esc(editing ? editing.icon : "fa-helmet-safety") + '" required></div>' +
      '<div class="form-group"><label for="srvDesc">Description principale</label><input id="srvDesc" type="text" value="' + esc(editing ? editing.description : "") + '" placeholder="Description du service..." required></div>' +
      '<div class="form-group"><label for="srvLink">Lien externe / Site du pôle (optionnel)</label><input id="srvLink" type="url" value="' + esc(editing && editing.link_url ? editing.link_url : "") + '" placeholder="https://..."></div>' +
      '<div class="form-group" style="grid-column:1 / -1;"><label for="srvPoints">Détails point par point (1 point par ligne)</label><textarea id="srvPoints" rows="3" placeholder="Ex: Conception architecturale&#10;Suivi technique et contrôle qualité">' + esc(editing && editing.points ? editing.points : "") + "</textarea></div>" +
      '<div style="display:flex;gap:10px;"><button type="submit" class="btn btn-primary"><i class="fa-solid ' + (editing ? "fa-floppy-disk" : "fa-plus") + '"></i> ' + (editing ? "Mettre à jour" : "Ajouter un service") + "</button>" +
      (editing ? '<button type="button" class="btn btn-outline" id="cancelEditSrv">Annuler</button>' : "") + "</div></form>" +
      '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Service</th><th>Catégorie</th><th>Statut</th><th>Actions</th></tr></thead><tbody>' +
      (items.length ? items.map(function (s) {
        return "<tr><td><strong>" + esc(s.title) + '</strong><div style="font-size:0.8rem;color:var(--text-secondary);">' + esc(s.description) + "</div></td><td>" + esc(s.category) + '</td><td><span class="status-badge ' + (s.active ? "status-new" : "status-error") + '">' + (s.active ? "Actif" : "Masqué") + '</span></td><td style="display:flex;gap:6px;flex-wrap:wrap;"><button type="button" class="btn btn-outline btn-sm" data-edit-srv="' + esc(s.id) + '"><i class="fa-solid fa-pen"></i></button><button type="button" class="btn btn-outline btn-sm" data-toggle-srv="' + esc(s.id) + '">' + (s.active ? "Masquer" : "Activer") + '</button><button type="button" class="btn btn-danger btn-sm" data-del-srv="' + esc(s.id) + '"><i class="fa-solid fa-trash"></i></button></td></tr>';
      }).join("") : '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:18px;">Aucun service trouvé.</td></tr>') + "</tbody></table></div></div>";

    bindImageFields(root);

    document.getElementById("serviceForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var payload = {
        title: document.getElementById("srvTitle").value.trim(),
        category: document.getElementById("srvCat").value.trim(),
        image: document.getElementById("srvImg").value,
        icon: document.getElementById("srvIcon").value.trim(),
        description: document.getElementById("srvDesc").value.trim(),
        linkUrl: document.getElementById("srvLink").value.trim(),
        points: document.getElementById("srvPoints").value.trim()
      };
      try {
        if (editing) {
          await window.DirnexApi.updateItem("services", editing.id, payload);
          editingIds.services = null;
          showToast("Service mis à jour");
        } else {
          await window.DirnexApi.createItem("services", payload);
          showToast("Service ajouté");
        }
        renderCurrentView();
      } catch (err) { handleApiError(err); }
    });
    if (editing) {
      document.getElementById("cancelEditSrv").addEventListener("click", function () { editingIds.services = null; renderCurrentView(); });
    }
    root.querySelectorAll("[data-edit-srv]").forEach(function (btn) {
      btn.addEventListener("click", function () { editingIds.services = btn.getAttribute("data-edit-srv"); renderCurrentView(); });
    });
    root.querySelectorAll("[data-toggle-srv]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        try { await window.DirnexApi.toggleItem("services", btn.getAttribute("data-toggle-srv")); renderCurrentView(); } catch (err) { handleApiError(err); }
      });
    });
    root.querySelectorAll("[data-del-srv]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        try { await window.DirnexApi.deleteItem("services", btn.getAttribute("data-del-srv")); showToast("Service supprimé"); renderCurrentView(); } catch (err) { handleApiError(err); }
      });
    });
  }

  function renderRealisations(data, root) {
    var editing = editingIds.realisations ? data.realisations.find(function (r) { return r.id === editingIds.realisations; }) : null;
    var cats = ["Bâtiments résidentiels", "Bâtiments commerciaux", "Génie civil", "Rénovation", "Électricité & Plomberie"];
    var statuses = ["Livré", "En cours", "À venir"];
    var qLower = currentSearch.toLowerCase();
    var filteredReals = (data.realisations || []).filter(function (r) {
      return !qLower || (r.title || "").toLowerCase().includes(qLower) || (r.category || "").toLowerCase().includes(qLower) || (r.location || "").toLowerCase().includes(qLower);
    });

    root.innerHTML =
      '<div class="view-header"><div><h2>Gestion des réalisations</h2><p>Ajoutez, modifiez ou envoyez vers la corbeille les projets affichés sur le site.</p></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
      '<button type="button" class="btn btn-outline" id="openTrashFromReal"><i class="fa-solid fa-trash-can"></i> Corbeille (' + (data.trash || []).length + ')</button>' +
      '<a href="realisations.html" target="_blank" class="btn btn-outline"><i class="fa-solid fa-eye"></i> Page publique</a></div></div>' +
      '<div class="admin-card"><form id="realForm" class="form-grid-2" style="margin-bottom:20px;">' +
      '<div class="form-group"><label for="rTitle">Titre du projet</label><input id="rTitle" type="text" value="' + esc(editing ? editing.title : "") + '" placeholder="Ex: Résidence Acacia" required></div>' +
      '<div class="form-group"><label for="rCat">Catégorie (modifiable ou personnalisée)</label><input id="rCat" list="rCatList" type="text" value="' + esc(editing ? editing.category : cats[0]) + '" required>' +
      '<datalist id="rCatList">' + cats.map(function (c) { return '<option value="' + esc(c) + '">'; }).join("") + "</datalist></div>" +
      '<div class="form-group"><label for="rLoc">Lieu</label><input id="rLoc" type="text" value="' + esc(editing ? editing.location : "Lubumbashi") + '" required></div>' +
      buildImageField("rImg", "Photographie (Galerie, URL ou importer)", editing ? editing.image : "", data.gallery, "") +
      '<div class="form-group"><label for="rStatus">Statut</label><select id="rStatus">' +
      statuses.map(function (s) { return "<option " + (editing && editing.status === s ? "selected" : "") + ">" + esc(s) + "</option>"; }).join("") + "</select></div>" +
      '<div class="form-group"><label for="rYear">Année</label><input id="rYear" type="text" value="' + esc(editing ? editing.year : "2026") + '" required></div>' +
      '<div class="form-group" style="grid-column:1 / -1;"><label for="rSum">Résumé / Description complète</label><textarea id="rSum" rows="3" placeholder="Description détaillée du chantier..." required>' + esc(editing ? editing.summary : "") + "</textarea></div>" +
      '<div style="display:flex;gap:10px;"><button type="submit" class="btn btn-primary"><i class="fa-solid ' + (editing ? "fa-floppy-disk" : "fa-plus") + '"></i> ' + (editing ? "Mettre à jour" : "Publier la réalisation") + "</button>" +
      (editing ? '<button type="button" class="btn btn-outline" id="cancelEditReal">Annuler</button>' : "") + "</div></form>" +
      '<div class="media-grid">' +
      (filteredReals.length ? filteredReals.map(function (r) {
        return '<div class="media-item"><img src="' + esc(r.image) + '" alt="' + esc(r.title) + '"><div class="media-item-body"><span class="status-badge ' + statusClass(r.status) + '" style="margin-bottom:6px;">' + esc(r.status) + "</span><strong>" + esc(r.title) + "</strong><span>" + esc(r.category + " • " + r.location + " • " + r.year) + '</span><div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;"><button type="button" class="btn btn-outline btn-sm" data-edit-real="' + esc(r.id) + '"><i class="fa-solid fa-pen"></i> Modifier</button><button type="button" class="btn btn-danger btn-sm" data-del-real="' + esc(r.id) + '"><i class="fa-solid fa-trash-can"></i> Corbeille</button></div></div></div>';
      }).join("") : '<p style="color:var(--text-muted);padding:12px 0;">Aucune réalisation publiée pour le moment.</p>') + "</div></div>";

    document.getElementById("openTrashFromReal").addEventListener("click", function () { navigateTo("trash"); });
    bindImageFields(root);
    document.getElementById("realForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var payload = {
        title: document.getElementById("rTitle").value.trim(),
        category: document.getElementById("rCat").value.trim() || "Bâtiments résidentiels",
        location: document.getElementById("rLoc").value.trim(),
        image: document.getElementById("rImg").value.trim(),
        status: document.getElementById("rStatus").value,
        year: document.getElementById("rYear").value.trim(),
        summary: document.getElementById("rSum").value.trim()
      };
      try {
        if (editing) {
          await window.DirnexApi.updateItem("realisations", editing.id, payload);
          editingIds.realisations = null;
          showToast("Réalisation mise à jour");
        } else {
          await window.DirnexApi.createItem("realisations", payload);
          showToast("Réalisation enregistrée");
        }
        renderCurrentView();
      } catch (err) { handleApiError(err); }
    });
    if (editing) {
      document.getElementById("cancelEditReal").addEventListener("click", function () { editingIds.realisations = null; renderCurrentView(); });
    }
    root.querySelectorAll("[data-edit-real]").forEach(function (btn) {
      btn.addEventListener("click", function () { editingIds.realisations = btn.getAttribute("data-edit-real"); renderCurrentView(); });
    });
    root.querySelectorAll("[data-del-real]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        try { await window.DirnexApi.deleteItem("realisations", btn.getAttribute("data-del-real")); showToast("Déplacé dans la corbeille"); renderCurrentView(); } catch (err) { handleApiError(err); }
      });
    });
  }

  function renderGallery(data, root) {
    root.innerHTML =
      '<div class="view-header"><div><h2>Galerie photos &amp; Médias</h2><p>Ajoutez des photographies depuis votre ordinateur ou via une URL internet (utilisables partout sur le site).</p></div></div>' +
      '<div class="admin-card"><form id="addGalleryForm" class="form-grid-2" style="margin-bottom:20px;">' +
      '<div class="form-group"><label for="galLabel">Libellé de la photo</label><input id="galLabel" type="text" placeholder="Ex: Chantier Kolwezi 2026" required></div>' +
      '<div class="form-group"><label for="galUrl">URL internet (https://...)</label><input id="galUrl" type="url" placeholder="https://exemple.com/photo.jpg"></div>' +
      '<div class="form-group" style="grid-column:1 / -1;"><label for="galFile">Ou importer un fichier image (JPEG, PNG, WEBP)</label><input id="galFile" type="file" accept="image/*"></div>' +
      '<div><button type="submit" class="btn btn-primary"><i class="fa-solid fa-plus"></i> Ajouter à la galerie</button></div></form>' +
      '<div class="media-grid">' +
      (data.gallery || []).map(function (g) {
        return '<div class="media-item"><img src="' + esc(g.file) + '" alt="' + esc(g.label) + '"><div class="media-item-body"><strong>' + esc(g.label) + '</strong><span style="word-break:break-all;">' + esc(g.file) + '</span><div style="margin-top:8px;"><button type="button" class="btn btn-danger btn-sm" data-del-gal="' + esc(g.file) + '"><i class="fa-solid fa-trash"></i> Supprimer</button></div></div></div>';
      }).join("") + "</div></div>";

    document.getElementById("addGalleryForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var label = document.getElementById("galLabel").value.trim();
      var url = document.getElementById("galUrl").value.trim();
      var fileInput = document.getElementById("galFile");
      try {
        if (fileInput && fileInput.files && fileInput.files[0]) {
          var file = fileInput.files[0];
          var dataUrl = await new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () { resolve(reader.result); };
            reader.onerror = function () { reject(new Error("Lecture du fichier impossible")); };
            reader.readAsDataURL(file);
          });
          await window.DirnexApi.addGalleryItem({ label: label, filename: file.name, dataUrl: dataUrl });
        } else if (url) {
          await window.DirnexApi.addGalleryItem({ label: label, url: url });
        } else {
          showToast("Indiquez une URL internet ou sélectionnez un fichier image.");
          return;
        }
        showToast("Photo ajoutée à la galerie");
        renderCurrentView();
      } catch (err) { handleApiError(err); }
    });

    root.querySelectorAll("[data-del-gal]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        try {
          await window.DirnexApi.deleteGalleryItem(btn.getAttribute("data-del-gal"));
          showToast("Photo retirée de la galerie");
          renderCurrentView();
        } catch (err) { handleApiError(err); }
      });
    });
  }

  function extractEmail(str) {
    var m = String(str || "").match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    return m ? m[0] : "";
  }

  function renderQuotes(data, root) {
    var statuses = ["Tous", "Nouveau", "En cours", "Traité", "Terminé"];
    var filtered = (data.quotes || []).filter(function (q) {
      var matchStatus = currentQuoteFilter === "Tous" || q.status === currentQuoteFilter;
      var qLower = currentSearch.toLowerCase();
      var matchSearch = !qLower || (q.client || "").toLowerCase().includes(qLower) || (q.service || "").toLowerCase().includes(qLower) || (q.id || "").toLowerCase().includes(qLower) || (q.message || "").toLowerCase().includes(qLower);
      return matchStatus && matchSearch;
    });

    var selected = selectedQuoteId ? (data.quotes || []).find(function (q) { return q.id === selectedQuoteId; }) : null;
    var defaultCompanyEmail = (data.settings && data.settings.companyEmail) || "contact@dirnex.cd";

    var detailHtml = "";
    if (selected) {
      var clientEmail = extractEmail(selected.contact_ref);
      var defaultSubject = "Réponse DIRNEX — " + (selected.service || "Votre demande") + " (" + selected.id + ")";
      var defaultBody = "Bonjour " + (selected.client || "") + ",\n\nMerci pour votre message concernant « " + (selected.service || "votre demande") + " ».\n\n";
      var repliesList = (selected.replies || []).map(function (r) {
        return '<div style="padding:10px 12px;border:1px solid var(--border-color);border-radius:8px;margin-bottom:8px;background:var(--surface-input);">' +
          '<div style="font-size:0.8rem;color:var(--text-muted);display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
          '<span><strong>De :</strong> ' + esc(r.from_email) + ' → <strong>À :</strong> ' + esc(r.to_email) + "</span>" +
          "<span>" + esc(r.sent_at) + " (" + esc(r.mail_status === "sent" ? "Envoyé" : "Enregistré") + ")</span></div>" +
          '<div style="font-weight:600;margin:4px 0;color:var(--text-heading);">' + esc(r.subject) + "</div>" +
          '<div style="white-space:pre-wrap;font-size:0.9rem;color:var(--text-primary);">' + esc(r.body) + "</div></div>";
      }).join("");

      detailHtml =
        '<div class="admin-card" id="quoteDetailCard" style="border:1px solid var(--color-brand-primary);">' +
        '<div class="admin-card-head"><div><h3><i class="fa-solid fa-envelope-open-text"></i> Message de ' + esc(selected.client) + " <code>" + esc(selected.id) + "</code></h3>" +
        '<span class="admin-card-sub">' + esc(selected.service) + " • " + esc(selected.date) + " • Budget : " + esc(selected.budget || "À estimer") + "</span></div>" +
        '<button type="button" class="btn btn-outline btn-sm" id="closeQuoteDetailBtn"><i class="fa-solid fa-xmark"></i> Fermer</button></div>' +
        '<div style="margin-bottom:14px;font-size:0.9rem;"><strong>Coordonnées :</strong> ' + esc(selected.contact_ref || "Via formulaire") + "</div>" +
        '<div style="padding:14px;border-radius:10px;background:var(--surface-input);border:1px solid var(--border-color);white-space:pre-wrap;line-height:1.6;margin-bottom:18px;">' + esc(selected.message) + "</div>" +
        (repliesList ? '<div style="margin-bottom:18px;"><h4 style="margin:0 0 8px;font-size:0.92rem;">Réponses envoyées</h4>' + repliesList + "</div>" : "") +
        '<form id="quoteReplyForm" class="form-grid-2">' +
        '<div class="form-group"><label for="replyFromEmail">De (E-mail entreprise — défaut Paramètres)</label><input id="replyFromEmail" type="email" value="' + esc(defaultCompanyEmail) + '" required></div>' +
        '<div class="form-group"><label for="replyToEmail">À (E-mail du client)</label><input id="replyToEmail" type="email" value="' + esc(clientEmail) + '" placeholder="client@exemple.com" required></div>' +
        '<div class="form-group" style="grid-column:1 / -1;"><label for="replySubject">Objet</label><input id="replySubject" type="text" value="' + esc(defaultSubject) + '" required></div>' +
        '<div class="form-group" style="grid-column:1 / -1;"><label for="replyBody">Votre réponse</label><textarea id="replyBody" rows="4" required>' + esc(defaultBody) + "</textarea></div>" +
        '<div style="grid-column:1 / -1;display:flex;gap:10px;flex-wrap:wrap;">' +
        '<button type="submit" class="btn btn-primary"><i class="fa-solid fa-paper-plane"></i> Envoyer la réponse</button>' +
        '<a id="replyMailtoLink" class="btn btn-outline" href="#"><i class="fa-solid fa-up-right-from-square"></i> Ouvrir dans la messagerie (mailto)</a>' +
        "</div></form></div>";
    }

    root.innerHTML =
      '<div class="view-header"><div><h2>Demandes de devis &amp; Messages</h2><p>Cliquez sur une demande pour lire tout le contenu et répondre directement par e-mail.</p></div>' +
      '<button type="button" class="btn btn-outline" id="exportQuotesBtn"><i class="fa-solid fa-download"></i> Exporter CSV</button></div>' +
      detailHtml +
      '<div class="admin-card"><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px;">' +
      statuses.map(function (st) {
        return '<button type="button" class="btn btn-sm ' + (currentQuoteFilter === st ? "btn-primary" : "btn-outline") + '" data-q-filter="' + esc(st) + '">' + esc(st) + "</button>";
      }).join("") +
      '</div><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Réf.</th><th>Client</th><th>Type / Service</th><th>Budget</th><th>Date</th><th>Statut</th><th>Actions</th></tr></thead><tbody>' +
      (filtered.length === 0
        ? '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:24px;">Aucune demande trouvée.</td></tr>'
        : filtered.map(function (q) {
            var isSel = selectedQuoteId === q.id;
            return '<tr style="cursor:pointer;' + (isSel ? "background:var(--surface-input);" : "") + '" data-open-quote="' + esc(q.id) + '"><td><code>' + esc(q.id) + "</code></td><td><strong>" + esc(q.client) + '</strong><div style="font-size:0.78rem;color:var(--text-muted);">' + esc(q.contact_ref || "Via formulaire") + "</div></td><td>" + esc(q.service) + '<div style="font-size:0.78rem;color:var(--text-secondary);max-width:260px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + esc(q.message) + "</div></td><td>" + esc(q.budget || "À estimer") + "</td><td>" + esc(q.date) + '</td><td><select class="form-control" style="padding:5px 8px;font-size:0.8rem;" data-q-status="' + esc(q.id) + '">' +
              ["Nouveau", "En cours", "Traité", "Terminé"].map(function (opt) { return '<option value="' + opt + '" ' + (q.status === opt ? "selected" : "") + ">" + opt + "</option>"; }).join("") +
              '</select></td><td style="display:flex;gap:6px;flex-wrap:wrap;"><button type="button" class="btn btn-outline btn-sm" data-open-quote-btn="' + esc(q.id) + '"><i class="fa-solid fa-eye"></i> Ouvrir</button><button type="button" class="btn btn-danger btn-sm" data-del-quote="' + esc(q.id) + '"><i class="fa-solid fa-trash"></i></button></td></tr>';
          }).join("")) + "</tbody></table></div></div>";

    if (selected) {
      document.getElementById("closeQuoteDetailBtn").addEventListener("click", function () {
        selectedQuoteId = null;
        renderCurrentView();
      });
      var fromInp = document.getElementById("replyFromEmail");
      var toInp = document.getElementById("replyToEmail");
      var subInp = document.getElementById("replySubject");
      var bodyInp = document.getElementById("replyBody");
      var mailtoLink = document.getElementById("replyMailtoLink");
      var syncMailto = function () {
        if (!mailtoLink) return;
        var toVal = (toInp.value || "").trim();
        var params = [
          "subject=" + encodeURIComponent(subInp.value || ""),
          "body=" + encodeURIComponent(bodyInp.value || "")
        ];
        mailtoLink.href = "mailto:" + encodeURIComponent(toVal) + "?" + params.join("&");
      };
      syncMailto();
      [fromInp, toInp, subInp, bodyInp].forEach(function (el) { el.addEventListener("input", syncMailto); });
      if (mailtoLink) {
        mailtoLink.addEventListener("click", function (e) {
          if (!(toInp.value || "").trim()) {
            e.preventDefault();
            showToast("Veuillez saisir l'adresse e-mail du destinataire.");
          }
        });
      }

      document.getElementById("quoteReplyForm").addEventListener("submit", async function (e) {
        e.preventDefault();
        try {
          var res = await window.DirnexApi.replyToQuote(selected.id, {
            fromEmail: document.getElementById("replyFromEmail").value.trim(),
            toEmail: toInp.value.trim(),
            subject: subInp.value.trim(),
            body: bodyInp.value.trim()
          });
          showToast((res && res.mailDetail) || "Réponse enregistrée");
          renderCurrentView();
        } catch (err) { handleApiError(err); }
      });
    }

    root.querySelectorAll("[data-open-quote]").forEach(function (row) {
      row.addEventListener("click", function (e) {
        if (e.target.closest("select, button")) return;
        selectedQuoteId = row.getAttribute("data-open-quote");
        renderCurrentView();
      });
    });
    root.querySelectorAll("[data-open-quote-btn]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        selectedQuoteId = btn.getAttribute("data-open-quote-btn");
        renderCurrentView();
      });
    });

    root.querySelectorAll("[data-q-filter]").forEach(function (btn) {
      btn.addEventListener("click", function () { currentQuoteFilter = btn.getAttribute("data-q-filter"); renderCurrentView(); });
    });
    root.querySelectorAll("[data-q-status]").forEach(function (sel) {
      sel.addEventListener("change", async function () {
        try {
          await window.DirnexApi.updateQuoteStatus(sel.getAttribute("data-q-status"), sel.value);
          showToast("Statut du devis mis à jour");
          renderCurrentView();
        } catch (err) { handleApiError(err); }
      });
    });
    root.querySelectorAll("[data-del-quote]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        try {
          await window.DirnexApi.deleteItem("quotes", btn.getAttribute("data-del-quote"));
          showToast("Demande supprimée");
          renderCurrentView();
        } catch (err) { handleApiError(err); }
      });
    });
    document.getElementById("exportQuotesBtn").addEventListener("click", function () {
      var csv = ["Ref,Client,Contact,Service,Budget,Date,Statut"].concat(
        filtered.map(function (q) {
          return [q.id, q.client, q.contact_ref, q.service, q.budget, q.date, q.status].map(function (c) { return '"' + String(c || "").replace(/"/g, '""') + '"'; }).join(",");
        })
      ).join("\n");
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
      a.download = "dirnex-demandes-devis.csv";
      a.click();
      showToast("Export CSV généré");
    });
  }

  function renderActualites(data, root) {
    var editing = editingIds.actualites ? data.actualites.find(function (n) { return n.id === editingIds.actualites; }) : null;
    var cats = ["Chantiers", "Entreprise", "Conseils techniques"];
    var qLower = currentSearch.toLowerCase();
    var filteredNews = (data.actualites || []).filter(function (n) {
      return !qLower || (n.title || "").toLowerCase().includes(qLower) || (n.category || "").toLowerCase().includes(qLower) || (n.summary || "").toLowerCase().includes(qLower);
    });

    root.innerHTML =
      '<div class="view-header"><div><h2>Actualités</h2><p>Articles publiés sur la page Actualités.</p></div><a href="actualites.html" target="_blank" class="btn btn-outline"><i class="fa-solid fa-eye"></i> Page publique</a></div>' +
      '<div class="admin-card"><form id="newsForm" class="form-grid-2" style="margin-bottom:18px;">' +
      '<div class="form-group"><label for="nTitle">Titre de l\'article</label><input id="nTitle" type="text" value="' + esc(editing ? editing.title : "") + '" required placeholder="Titre de l\'actualité"></div>' +
      '<div class="form-group"><label for="nCat">Catégorie (modifiable ou personnalisée)</label><input id="nCat" list="nCatList" type="text" value="' + esc(editing ? editing.category : cats[0]) + '" required>' +
      '<datalist id="nCatList">' + cats.map(function (c) { return '<option value="' + esc(c) + '">'; }).join("") + "</datalist></div>" +
      buildImageField("nImg", "Image (Galerie, URL ou importer)", editing ? editing.image : "", data.gallery, "") +
      '<div class="form-group"><label for="nSum">Résumé</label><input id="nSum" type="text" value="' + esc(editing ? editing.summary : "") + '" required placeholder="Résumé de l\'article..."></div>' +
      '<div style="display:flex;gap:10px;"><button type="submit" class="btn btn-primary"><i class="fa-solid ' + (editing ? "fa-floppy-disk" : "fa-plus") + '"></i> ' + (editing ? "Mettre à jour" : "Publier") + "</button>" +
      (editing ? '<button type="button" class="btn btn-outline" id="cancelEditNews">Annuler</button>' : "") + "</div></form>" +
      '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Article</th><th>Catégorie</th><th>Date</th><th>Statut</th><th>Actions</th></tr></thead><tbody>' +
      (filteredNews.length ? filteredNews.map(function (n) {
        return "<tr><td><strong>" + esc(n.title) + '</strong><div style="font-size:0.78rem;color:var(--text-secondary);">' + esc(n.summary) + "</div></td><td>" + esc(n.category) + "</td><td>" + esc(n.date) + '</td><td><span class="status-badge ' + (n.published ? "status-new" : "status-error") + '">' + (n.published ? "Publiée" : "Brouillon") + '</span></td><td style="display:flex;gap:6px;"><button type="button" class="btn btn-outline btn-sm" data-edit-news="' + esc(n.id) + '"><i class="fa-solid fa-pen"></i></button><button type="button" class="btn btn-outline btn-sm" data-toggle-news="' + esc(n.id) + '">' + (n.published ? "Dépublier" : "Publier") + '</button><button type="button" class="btn btn-danger btn-sm" data-del-news="' + esc(n.id) + '"><i class="fa-solid fa-trash"></i></button></td></tr>';
      }).join("") : '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:18px;">Aucune actualité trouvée.</td></tr>') + "</tbody></table></div></div>";

    bindImageFields(root);

    document.getElementById("newsForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var payload = {
        title: document.getElementById("nTitle").value.trim(),
        category: document.getElementById("nCat").value,
        image: document.getElementById("nImg").value,
        summary: document.getElementById("nSum").value.trim()
      };
      try {
        if (editing) {
          await window.DirnexApi.updateItem("actualites", editing.id, payload);
          editingIds.actualites = null;
          showToast("Actualité mise à jour");
        } else {
          await window.DirnexApi.createItem("actualites", payload);
          showToast("Actualité publiée");
        }
        renderCurrentView();
      } catch (err) { handleApiError(err); }
    });
    if (editing) {
      document.getElementById("cancelEditNews").addEventListener("click", function () { editingIds.actualites = null; renderCurrentView(); });
    }
    root.querySelectorAll("[data-edit-news]").forEach(function (btn) {
      btn.addEventListener("click", function () { editingIds.actualites = btn.getAttribute("data-edit-news"); renderCurrentView(); });
    });
    root.querySelectorAll("[data-toggle-news]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        try { await window.DirnexApi.toggleItem("actualites", btn.getAttribute("data-toggle-news")); renderCurrentView(); } catch (err) { handleApiError(err); }
      });
    });
    root.querySelectorAll("[data-del-news]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        try { await window.DirnexApi.deleteItem("actualites", btn.getAttribute("data-del-news")); showToast("Actualité supprimée"); renderCurrentView(); } catch (err) { handleApiError(err); }
      });
    });
  }

  function renderTeam(data, root) {
    var editing = editingIds.team ? data.team.find(function (m) { return m.id === editingIds.team; }) : null;
    root.innerHTML =
      '<div class="view-header"><div><h2>Équipe DIRNEX</h2><p>Membres clés de l\'ingénierie et de la conduite de travaux.</p></div></div>' +
      '<div class="admin-card"><form id="teamForm" class="form-grid-2" style="margin-bottom:18px;">' +
      '<div class="form-group"><label for="tName">Nom complet</label><input id="tName" type="text" value="' + esc(editing ? editing.name : "") + '" required placeholder="Nom & Prénom"></div>' +
      '<div class="form-group"><label for="tRole">Poste</label><input id="tRole" type="text" value="' + esc(editing ? editing.role : "") + '" required placeholder="Ex: Ingénieur Structures"></div>' +
      '<div class="form-group" style="grid-column:1 / -1;"><label for="tSpec">Spécialité</label><input id="tSpec" type="text" value="' + esc(editing ? editing.specialty : "") + '" required placeholder="Ex: Béton armé & suivi chantier"></div>' +
      buildImageField("tImage", "Photo du membre (centrée sur le site)", editing ? editing.image : "", data.gallery || [], "") +
      '<div style="display:flex;gap:10px;"><button type="submit" class="btn btn-primary"><i class="fa-solid ' + (editing ? "fa-floppy-disk" : "fa-user-plus") + '"></i> ' + (editing ? "Mettre à jour" : "Ajouter un membre") + "</button>" +
      (editing ? '<button type="button" class="btn btn-outline" id="cancelEditTeam">Annuler</button>' : "") + "</div></form>" +
      '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Photo</th><th>Nom</th><th>Poste</th><th>Spécialité</th><th>Statut</th><th>Action</th></tr></thead><tbody>' +
      data.team.map(function (m) {
        var photo = m.image
          ? '<img src="' + esc(m.image) + '" alt="' + esc(m.name) + '" style="width:44px;height:44px;border-radius:50%;object-fit:cover;display:inline-block;">'
          : '<span style="width:44px;height:44px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;background:var(--surface-alt);color:var(--text-muted);"><i class="fa-solid fa-user"></i></span>';
        return "<tr><td style=\"text-align:center;\">" + photo + "</td><td><strong>" + esc(m.name) + "</strong></td><td>" + esc(m.role) + "</td><td>" + esc(m.specialty) + '</td><td><span class="status-badge status-active">' + esc(m.status) + '</span></td><td style="display:flex;gap:6px;"><button type="button" class="btn btn-outline btn-sm" data-edit-team="' + esc(m.id) + '"><i class="fa-solid fa-pen"></i></button><button type="button" class="btn btn-danger btn-sm" data-del-team="' + esc(m.id) + '"><i class="fa-solid fa-trash"></i></button></td></tr>';
      }).join("") + "</tbody></table></div></div>";

    bindImageFields(root);
    document.getElementById("teamForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var payload = {
        name: document.getElementById("tName").value.trim(),
        role: document.getElementById("tRole").value.trim(),
        specialty: document.getElementById("tSpec").value.trim(),
        image: document.getElementById("tImage").value.trim()
      };
      try {
        if (editing) {
          await window.DirnexApi.updateItem("team", editing.id, payload);
          editingIds.team = null;
          showToast("Membre mis à jour");
        } else {
          await window.DirnexApi.createItem("team", payload);
          showToast("Membre ajouté");
        }
        renderCurrentView();
      } catch (err) { handleApiError(err); }
    });
    if (editing) {
      document.getElementById("cancelEditTeam").addEventListener("click", function () { editingIds.team = null; renderCurrentView(); });
    }
    root.querySelectorAll("[data-edit-team]").forEach(function (btn) {
      btn.addEventListener("click", function () { editingIds.team = btn.getAttribute("data-edit-team"); renderCurrentView(); });
    });
    root.querySelectorAll("[data-del-team]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        try { await window.DirnexApi.deleteItem("team", btn.getAttribute("data-del-team")); renderCurrentView(); } catch (err) { handleApiError(err); }
      });
    });
  }

  function renderTestimonials(data, root) {
    var editing = editingIds.testimonials ? data.testimonials.find(function (t) { return t.id === editingIds.testimonials; }) : null;
    var codes = data.reviewCodes || [];
    root.innerHTML =
      '<div class="view-header"><div><h2>Témoignages</h2><p>Avis clients affichés sur la page Actualités.</p></div></div>' +
      '<div class="admin-card" style="margin-bottom:18px;"><h3 style="margin:0 0 12px;">Codes d\'avis clients</h3>' +
      '<form id="reviewCodeForm" class="form-grid-2" style="margin-bottom:14px;">' +
      '<div class="form-group"><label for="rcClient">Client / Projet</label><input id="rcClient" type="text" placeholder="Ex: Villa Golf"></div>' +
      '<div class="form-group"><label for="rcUses">Utilisations max</label><input id="rcUses" type="number" min="1" max="20" value="1" title="Le code devient inutilisable après le premier avis déposé"></div>' +
      '<div style="grid-column:1 / -1;"><button type="submit" class="btn btn-primary"><i class="fa-solid fa-qrcode"></i> Générer un code + QR</button></div>' +
      '</form>' +
      (codes.length ? '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Code</th><th>Client</th><th>QR / Lien</th><th>Utilisé</th><th>Statut</th><th>Actions</th></tr></thead><tbody>' +
        codes.map(function (r) {
          var qr = r.qrSvg ? '<div class="review-qr">' + r.qrSvg + '</div>' : '<span style="font-size:.8rem;color:var(--text-muted);">QR indisponible</span>';
          return '<tr><td><code>' + esc(r.code) + '</code></td><td>' + esc(r.clientLabel || "—") + '</td><td>' + qr + '<div style="margin-top:6px;"><a class="btn btn-outline btn-sm" href="' + esc(r.reviewUrl || "#") + '" target="_blank" rel="noopener"><i class="fa-solid fa-arrow-up-right-from-square"></i> Ouvrir</a></div></td><td>' + esc(r.uses + "/" + r.maxUses) + '</td><td><span class="status-badge ' + (r.status === "Actif" ? "status-new" : (r.status === "Utilisé" ? "status-done" : "status-error")) + '">' + esc(r.status) + '</span></td><td><button type="button" class="btn btn-danger btn-sm" data-revoke-review="' + esc(r.id) + '" ' + (r.status !== "Actif" ? "disabled" : "") + '><i class="fa-solid fa-ban"></i></button></td></tr>';
        }).join("") + '</tbody></table></div>' : '<p style="color:var(--text-muted);margin:0;">Aucun code généré pour le moment.</p>') +
      '</div>' +
      '<div class="admin-card"><form id="testForm" class="form-grid-2" style="margin-bottom:18px;">' +
      '<div class="form-group"><label for="tsAuthor">Client</label><input id="tsAuthor" type="text" value="' + esc(editing ? editing.author : "") + '" required placeholder="Nom du client"></div>' +
      '<div class="form-group"><label for="tsComp">Projet / Entreprise</label><input id="tsComp" type="text" value="' + esc(editing ? editing.company : "") + '" required placeholder="Ex: Villa Golf"></div>' +
      '<div class="form-group" style="grid-column:1 / -1;"><label for="tsQuote">Témoignage</label><input id="tsQuote" type="text" value="' + esc(editing ? editing.quote : "") + '" required placeholder="Avis du client..."></div>' +
      '<div style="display:flex;gap:10px;"><button type="submit" class="btn btn-primary"><i class="fa-solid ' + (editing ? "fa-floppy-disk" : "fa-plus") + '"></i> ' + (editing ? "Mettre à jour" : "Ajouter") + "</button>" +
      (editing ? '<button type="button" class="btn btn-outline" id="cancelEditTest">Annuler</button>' : "") + "</div></form>" +
      '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Client</th><th>Projet</th><th>Commentaire</th><th>Statut</th><th>Actions</th></tr></thead><tbody>' +
      data.testimonials.map(function (t) {
        return "<tr><td><strong>" + esc(t.author) + "</strong></td><td>" + esc(t.company) + "</td><td>" + esc(t.quote) + '</td><td><span class="status-badge ' + (t.published ? "status-new" : "status-error") + '">' + (t.published ? "Publié" : "Masqué") + '</span></td><td style="display:flex;gap:6px;"><button type="button" class="btn btn-outline btn-sm" data-edit-test="' + esc(t.id) + '"><i class="fa-solid fa-pen"></i></button><button type="button" class="btn btn-outline btn-sm" data-toggle-test="' + esc(t.id) + '">' + (t.published ? "Masquer" : "Publier") + '</button><button type="button" class="btn btn-danger btn-sm" data-del-test="' + esc(t.id) + '"><i class="fa-solid fa-trash"></i></button></td></tr>';
      }).join("") + "</tbody></table></div></div>";

    document.getElementById("reviewCodeForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      try {
        await window.DirnexApi.createReviewCode({
          clientLabel: document.getElementById("rcClient").value.trim(),
          maxUses: Number(document.getElementById("rcUses").value || 1)
        });
        showToast("Code d'avis généré");
        renderCurrentView();
      } catch (err) { handleApiError(err); }
    });
    root.querySelectorAll("[data-revoke-review]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        try { await window.DirnexApi.revokeReviewCode(btn.getAttribute("data-revoke-review")); renderCurrentView(); } catch (err) { handleApiError(err); }
      });
    });

    document.getElementById("testForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var payload = {
        author: document.getElementById("tsAuthor").value.trim(),
        company: document.getElementById("tsComp").value.trim(),
        quote: document.getElementById("tsQuote").value.trim()
      };
      try {
        if (editing) {
          await window.DirnexApi.updateItem("testimonials", editing.id, payload);
          editingIds.testimonials = null;
          showToast("Témoignage mis à jour");
        } else {
          await window.DirnexApi.createItem("testimonials", payload);
          showToast("Témoignage ajouté");
        }
        renderCurrentView();
      } catch (err) { handleApiError(err); }
    });
    if (editing) {
      document.getElementById("cancelEditTest").addEventListener("click", function () { editingIds.testimonials = null; renderCurrentView(); });
    }
    root.querySelectorAll("[data-edit-test]").forEach(function (btn) {
      btn.addEventListener("click", function () { editingIds.testimonials = btn.getAttribute("data-edit-test"); renderCurrentView(); });
    });
    root.querySelectorAll("[data-toggle-test]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        try { await window.DirnexApi.toggleItem("testimonials", btn.getAttribute("data-toggle-test")); renderCurrentView(); } catch (err) { handleApiError(err); }
      });
    });
    root.querySelectorAll("[data-del-test]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        try { await window.DirnexApi.deleteItem("testimonials", btn.getAttribute("data-del-test")); renderCurrentView(); } catch (err) { handleApiError(err); }
      });
    });
  }

  function renderUsers(data, root) {
    var editing = editingIds.users ? data.users.find(function (u) { return u.id === editingIds.users; }) : null;
    var roles = ["Administrateur", "Éditeur CMS", "Gestionnaire Devis"];
    var statuses = ["Actif", "Inactif"];
    root.innerHTML =
      '<div class="view-header"><div><h2>Gestion des accès</h2><p>Comptes d\'administration gérés sur le serveur.</p></div></div>' +
      '<div class="admin-card"><form id="addUserForm" class="form-grid-2" style="margin-bottom:18px;">' +
      '<div class="form-group"><label for="uUsername">Identifiant</label><input id="uUsername" type="text" value="' + esc(editing ? editing.username : "") + '" ' + (editing ? "disabled" : "required") + ' placeholder="identifiant_dirnex"></div>' +
      '<div class="form-group"><label for="uName">Nom affiché</label><input id="uName" type="text" value="' + esc(editing ? editing.name : "") + '" required placeholder="Nom complet"></div>' +
      '<div class="form-group"><label for="uPass">' + (editing ? "Nouveau mot de passe (laisser vide pour conserver)" : "Mot de passe") + '</label><input id="uPass" type="password" ' + (editing ? "" : "required") + ' placeholder="' + (editing ? "Optionnel" : "Mot de passe sécurisé") + '"></div>' +
      '<div class="form-group"><label for="uRole">Rôle</label><select id="uRole">' +
      roles.map(function (r) { return "<option " + (editing && editing.role === r ? "selected" : "") + ">" + esc(r) + "</option>"; }).join("") +
      "</select></div>" +
      (editing ? '<div class="form-group"><label for="uStatus">Statut</label><select id="uStatus">' + statuses.map(function (st) { return "<option " + (editing.status === st ? "selected" : "") + ">" + esc(st) + "</option>"; }).join("") + "</select></div>" : "") +
      '<div style="grid-column:1 / -1;display:flex;gap:10px;"><button type="submit" class="btn btn-primary"><i class="fa-solid ' + (editing ? "fa-floppy-disk" : "fa-plus") + '"></i> ' + (editing ? "Mettre à jour" : "Ajouter un accès") + "</button>" +
      (editing ? '<button type="button" class="btn btn-outline" id="cancelEditUser">Annuler</button>' : "") + "</div></form>" +
      '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Identifiant</th><th>Nom</th><th>Rôle</th><th>Statut</th><th>Actions</th></tr></thead><tbody>' +
      data.users.map(function (u) {
        return "<tr><td><code>" + esc(u.username) + "</code></td><td><strong>" + esc(u.name) + "</strong></td><td>" + esc(u.role) + '</td><td><span class="status-badge ' + statusClass(u.status) + '">' + esc(u.status) + '</span></td><td style="display:flex;gap:6px;"><button type="button" class="btn btn-outline btn-sm" data-edit-user="' + esc(u.id) + '"><i class="fa-solid fa-pen"></i></button><button type="button" class="btn btn-danger btn-sm" data-del-user="' + esc(u.id) + '"><i class="fa-solid fa-trash"></i></button></td></tr>';
      }).join("") + "</tbody></table></div></div>";

    document.getElementById("addUserForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      try {
        if (editing) {
          var upd = {
            name: document.getElementById("uName").value.trim(),
            role: document.getElementById("uRole").value,
            status: document.getElementById("uStatus").value
          };
          var newPw = document.getElementById("uPass").value;
          if (newPw) upd.password = newPw;
          await window.DirnexApi.updateItem("users", editing.id, upd);
          editingIds.users = null;
          showToast("Compte mis à jour");
        } else {
          await window.DirnexApi.createItem("users", {
            username: document.getElementById("uUsername").value.trim(),
            name: document.getElementById("uName").value.trim(),
            password: document.getElementById("uPass").value,
            role: document.getElementById("uRole").value
          });
          showToast("Accès ajouté");
        }
        renderCurrentView();
      } catch (err) { handleApiError(err); }
    });
    if (editing) {
      document.getElementById("cancelEditUser").addEventListener("click", function () { editingIds.users = null; renderCurrentView(); });
    }
    root.querySelectorAll("[data-edit-user]").forEach(function (btn) {
      btn.addEventListener("click", function () { editingIds.users = btn.getAttribute("data-edit-user"); renderCurrentView(); });
    });
    root.querySelectorAll("[data-del-user]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        var ok = await askConfirm("Supprimer ce compte ?", "L'utilisateur ne pourra plus accéder au Back-office.", "Supprimer");
        if (!ok) return;
        try {
          await window.DirnexApi.deleteItem("users", btn.getAttribute("data-del-user"));
          showToast("Compte supprimé");
          renderCurrentView();
        } catch (err) { handleApiError(err); }
      });
    });
  }

  function renderNotifications(data, root) {
    root.innerHTML =
      '<div class="view-header"><div><h2>Notifications</h2><p>Alertes système et nouvelles soumissions clients.</p></div>' +
      '<button type="button" class="btn btn-outline" id="notifViewMarkAll"><i class="fa-solid fa-check-double"></i> Tout marquer comme lu</button></div>' +
      '<div class="admin-card">' +
      data.notifications.map(function (n) {
        return '<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px;border-bottom:1px solid var(--border-color);"><div><strong style="color:var(--text-heading);">' + (n.read ? "" : '<span style="color:var(--color-brand-primary)">● </span>') + esc(n.title) + '</strong><div style="color:var(--text-secondary);font-size:0.9rem;">' + esc(n.detail) + '</div><div style="color:var(--text-muted);font-size:0.78rem;margin-top:4px;">' + esc(n.time) + '</div></div><button type="button" class="btn btn-outline btn-sm" data-toggle-notif="' + esc(n.id) + '">' + (n.read ? "Non lu" : "Marquer lu") + "</button></div>";
      }).join("") + "</div>";

    document.getElementById("notifViewMarkAll").addEventListener("click", async function () {
      try { await window.DirnexApi.markAllNotificationsRead(); renderCurrentView(); } catch (err) { handleApiError(err); }
    });
    root.querySelectorAll("[data-toggle-notif]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        try { await window.DirnexApi.toggleItem("notifications", btn.getAttribute("data-toggle-notif")); renderCurrentView(); } catch (err) { handleApiError(err); }
      });
    });
  }

  function renderSettings(data, root) {
    var s = data.settings;
    var logoOpts = (data.gallery || []).map(function (g) {
      return '<option value="' + esc(g.file) + '" ' + (s.logoUrl === g.file ? "selected" : "") + ">" + esc(g.label) + "</option>";
    }).join("");
    var posOpts = [
      { v: "center center", l: "Centré (milieu)" },
      { v: "center top", l: "Haut centré" },
      { v: "center bottom", l: "Bas centré" },
      { v: "left center", l: "Gauche centré" },
      { v: "right center", l: "Droite centré" }
    ];
    var buildPosSelect = function (id, current) {
      return '<select id="' + id + '">' + posOpts.map(function (o) {
        return '<option value="' + o.v + '" ' + (current === o.v ? "selected" : "") + ">" + o.l + "</option>";
      }).join("") + "</select>";
    };

    root.innerHTML =
      '<div class="view-header"><div><h2>Paramètres de l\'application</h2><p>Tout est personnalisable : thème, logo, contacts, cadrage et hauteur des images, et SEO.</p></div></div>' +
      '<div class="admin-card"><div class="admin-card-head"><div><h3>Apparence &amp; Thème DIRNEX</h3><span class="admin-card-sub">Votre choix est mémorisé et appliqué simultanément au site public et au Back-office.</span></div><span class="status-badge status-new">Thème actif :&nbsp;<span data-theme-status-label>Auto</span></span></div><div data-theme-mount="cards"></div></div>' +
      '<div class="admin-card"><div class="admin-card-head"><h3>Identité, Logo, Présentation des images &amp; SEO</h3></div><form id="settingsForm" class="form-grid-2">' +
      '<div class="form-group"><label for="stName">Nom de l\'entreprise</label><input id="stName" type="text" value="' + esc(s.companyName) + '"></div>' +
      '<div class="form-group"><label for="stTagline">Slogan (Sous-titre logo)</label><input id="stTagline" type="text" value="' + esc(s.tagline) + '"></div>' +
      '<div class="form-group"><label for="stLogo">Logo du site (depuis Galerie)</label><select id="stLogo">' + logoOpts + "</select></div>" +
      '<div class="form-group"><label for="stLogoCustom">Ou URL personnalisée / Importer un logo</label><div style="display:flex;gap:8px;align-items:center;"><input id="stLogoCustom" type="text" value="' + esc(s.logoUrl) + '" placeholder="assets/images/dirnex.JPG ou https://..." style="flex:1;"><label class="btn btn-outline btn-sm" style="cursor:pointer;margin:0;white-space:nowrap;"><i class="fa-solid fa-upload"></i> Importer<input id="stLogoFile" type="file" accept="image/*" style="display:none;"></label></div></div>' +
      '<div class="form-group"><label for="stCity">Ville / Localisation</label><input id="stCity" type="text" value="' + esc(s.city) + '"></div>' +
      '<div class="form-group"><label for="stPhone">Téléphones de contact</label><input id="stPhone" type="text" value="' + esc(s.phone) + '"></div>' +
      '<div class="form-group" style="grid-column:1 / -1;"><label for="stCompanyEmail">E-mail de l\'entreprise par défaut (utilisé pour répondre aux clients)</label><input id="stCompanyEmail" type="email" value="' + esc(s.companyEmail || "contact@dirnex.cd") + '" placeholder="contact@dirnex.cd"></div>' +
      '<div class="form-group"><label for="stHeroHeight">Hauteur bannière principale (ex: 560px, 70vh)</label><input id="stHeroHeight" type="text" value="' + esc(s.heroHeight) + '"></div>' +
      '<div class="form-group"><label for="stHeroPos">Centrage image bannière</label>' + buildPosSelect("stHeroPos", s.heroPosition) + "</div>" +
      '<div class="form-group"><label for="stCardHeight">Hauteur des images de cartes (ex: 230px)</label><input id="stCardHeight" type="text" value="' + esc(s.cardImageHeight) + '"></div>' +
      '<div class="form-group"><label for="stCardFit">Présentation / cadrage des images</label><select id="stCardFit"><option value="cover" ' + (s.cardImageFit === "cover" ? "selected" : "") + '>Remplir le cadre (cover)</option><option value="contain" ' + (s.cardImageFit === "contain" ? "selected" : "") + ">Image entière (contain)</option></select></div>" +
      '<div class="form-group"><label for="stCardPos">Centrage images des cartes</label>' + buildPosSelect("stCardPos", s.cardImagePosition) + "</div>" +
      '<div class="form-group"><label for="stAboutHeight">Hauteur image À propos (ex: 380px)</label><input id="stAboutHeight" type="text" value="' + esc(s.aboutImageHeight) + '"></div>' +
      '<div class="form-group" style="grid-column:1 / -1;"><label for="stSeo">Titre SEO global</label><input id="stSeo" type="text" value="' + esc(s.seoTitle) + '"></div>' +
      '<div class="form-group" style="grid-column:1 / -1;"><label for="stFooterDesc">Description pied de page</label><input id="stFooterDesc" type="text" value="' + esc(s.footerDescription) + '"></div>' +
      '<div class="form-group" style="grid-column:1 / -1;"><label for="stCopyright">Mention légale (Copyright)</label><input id="stCopyright" type="text" value="' + esc(s.footerCopyright) + '"></div>' +
      '<div style="grid-column:1 / -1;display:flex;gap:12px;flex-wrap:wrap;"><button type="submit" class="btn btn-primary"><i class="fa-solid fa-floppy-disk"></i> Enregistrer tout</button><button type="button" class="btn btn-danger" id="resetAllDataBtn"><i class="fa-solid fa-rotate-left"></i> Réinitialiser la base SQLite</button></div></form></div>';

    if (window.DirnexTheme) window.DirnexTheme.mountAll();

    var logoSelect = document.getElementById("stLogo");
    var logoCustom = document.getElementById("stLogoCustom");
    var logoFile = document.getElementById("stLogoFile");
    if (logoSelect && logoCustom) {
      logoSelect.addEventListener("change", function () { logoCustom.value = logoSelect.value; });
    }
    if (logoFile && logoCustom) {
      logoFile.addEventListener("change", function () {
        var f = logoFile.files && logoFile.files[0];
        if (!f) return;
        var reader = new FileReader();
        reader.onload = async function () {
          try {
            var res = await window.DirnexApi.addGalleryItem({
              label: "Logo — " + (f.name.replace(/\.[^.]+$/, "") || "DIRNEX"),
              filename: f.name,
              dataUrl: reader.result
            });
            var gallery = (res && res.gallery) || [];
            var addedLogo = (res && res.added) || gallery[gallery.length - 1];
            if (addedLogo && addedLogo.file) {
              logoCustom.value = addedLogo.file;
              showToast("Logo importé — cliquez sur Enregistrer tout");
            }
          } catch (err) { handleApiError(err); }
        };
        reader.readAsDataURL(f);
      });
    }

    document.getElementById("settingsForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      try {
        var newLogo = document.getElementById("stLogoCustom").value.trim() || document.getElementById("stLogo").value;
        await window.DirnexApi.updateSettings({
          companyName: document.getElementById("stName").value.trim(),
          tagline: document.getElementById("stTagline").value.trim(),
          logoUrl: newLogo,
          city: document.getElementById("stCity").value.trim(),
          phone: document.getElementById("stPhone").value.trim(),
          companyEmail: document.getElementById("stCompanyEmail").value.trim(),
          heroHeight: document.getElementById("stHeroHeight").value.trim(),
          heroPosition: document.getElementById("stHeroPos").value,
          cardImageHeight: document.getElementById("stCardHeight").value.trim(),
          cardImageFit: document.getElementById("stCardFit").value,
          cardImagePosition: document.getElementById("stCardPos").value,
          aboutImageHeight: document.getElementById("stAboutHeight").value.trim(),
          seoTitle: document.getElementById("stSeo").value.trim(),
          footerDescription: document.getElementById("stFooterDesc").value.trim(),
          footerCopyright: document.getElementById("stCopyright").value.trim()
        });
        document.querySelectorAll(".sidebar-brand img, .login-brand img").forEach(function (img) {
          img.src = newLogo;
        });
        showToast("Paramètres, logo et présentation enregistrés");
      } catch (err) { handleApiError(err); }
    });

    document.getElementById("resetAllDataBtn").addEventListener("click", async function () {
      var ok = await askConfirm(
        "Réinitialiser la base SQLite ?",
        "Toutes les modifications, visites et demandes actuelles seront remises à zéro.",
        "Réinitialiser"
      );
      if (!ok) return;
      try {
        await window.DirnexApi.resetDatabase();
        showToast("Base de données réinitialisée");
        renderCurrentView();
      } catch (err) { handleApiError(err); }
    });
  }

  function renderTrash(data, root) {
    var items = data.trash || [];
    root.innerHTML =
      '<div class="view-header"><div><h2>Corbeille du système</h2><p>Restaurez les éléments supprimés (réalisations, services, actualités, demandes, équipe, témoignages) ou supprimez-les définitivement.</p></div>' +
      (items.length ? '<button type="button" class="btn btn-danger" id="emptyTrashBtn"><i class="fa-solid fa-trash"></i> Vider la corbeille</button>' : "") + "</div>" +
      '<div class="admin-card"><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Type</th><th>Élément</th><th>Détail</th><th>Supprimé le</th><th>Actions</th></tr></thead><tbody>' +
      (items.length ? items.map(function (t) {
        return "<tr><td><span class=\"status-badge status-progress\">" + esc(t.typeLabel || t.source_table) + "</span></td>" +
          "<td><strong>" + esc(t.title) + "</strong></td>" +
          "<td>" + esc(t.subtitle || "—") + "</td>" +
          "<td>" + esc(t.deleted_at) + "</td>" +
          '<td style="display:flex;gap:8px;flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-primary btn-sm" data-restore-trash="' + esc(t.id) + '"><i class="fa-solid fa-rotate-left"></i> Restaurer</button>' +
          '<button type="button" class="btn btn-danger btn-sm" data-purge-trash="' + esc(t.id) + '"><i class="fa-solid fa-xmark"></i> Supprimer définitivement</button></td></tr>';
      }).join("") : '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:24px;">La corbeille est vide.</td></tr>') +
      "</tbody></table></div></div>";

    var emptyBtn = document.getElementById("emptyTrashBtn");
    if (emptyBtn) {
      emptyBtn.addEventListener("click", async function () {
        var ok = await askConfirm(
          "Vider la corbeille ?",
          "Tous les éléments présents dans la corbeille seront supprimés définitivement.",
          "Vider tout"
        );
        if (!ok) return;
        try {
          await window.DirnexApi.emptyTrash();
          showToast("Corbeille vidée");
          renderCurrentView();
        } catch (err) { handleApiError(err); }
      });
    }
    root.querySelectorAll("[data-restore-trash]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        try {
          await window.DirnexApi.restoreTrashItem(btn.getAttribute("data-restore-trash"));
          showToast("Élément restauré avec succès");
          renderCurrentView();
        } catch (err) { handleApiError(err); }
      });
    });
    root.querySelectorAll("[data-purge-trash]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        var ok = await askConfirm(
          "Supprimer définitivement ?",
          "Cette action est irréversible et retirera définitivement cet élément.",
          "Supprimer"
        );
        if (!ok) return;
        try {
          await window.DirnexApi.purgeTrashItem(btn.getAttribute("data-purge-trash"));
          showToast("Élément supprimé définitivement");
          renderCurrentView();
        } catch (err) { handleApiError(err); }
      });
    });
  }

  async function renderCurrentView() {
    var root = document.getElementById("adminViewRoot");
    if (!root || !window.DirnexApi) return;
    try {
      var data = await window.DirnexApi.adminBootstrap();
      updateBadges(data);

      var views = {
        dashboard: renderDashboard,
        pages: renderPages,
        cms: renderCMS,
        services: renderServices,
        realisations: renderRealisations,
        gallery: renderGallery,
        quotes: renderQuotes,
        actualites: renderActualites,
        team: renderTeam,
        testimonials: renderTestimonials,
        users: renderUsers,
        notifications: renderNotifications,
        trash: renderTrash,
        settings: renderSettings
      };
      (views[currentView] || renderDashboard)(data, root);
    } catch (err) {
      handleApiError(err);
    }
  }

  function navigateTo(view) {
    currentView = view;
    document.querySelectorAll(".sidebar-nav .nav-item[data-view]").forEach(function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-view") === view);
    });
    var sidebar = document.getElementById("adminSidebar");
    var backdrop = document.getElementById("sidebarBackdrop");
    if (sidebar) sidebar.classList.remove("open");
    if (backdrop) backdrop.classList.remove("open");
    renderCurrentView();
  }

  async function initSession() {
    try {
      var me = await window.DirnexApi.me();
      if (me && me.authenticated) {
        showAdminShell(me.user);
        return;
      }
    } catch (e) {
      /* not authenticated */
    }
    showLoginScreen();
  }

  document.addEventListener("DOMContentLoaded", function () {
    var loginForm = document.getElementById("loginForm");
    if (loginForm) {
      loginForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var username = document.getElementById("loginUsername").value.trim();
        var pass = document.getElementById("loginPassword").value;
        var errBox = document.getElementById("loginError");
        try {
          var res = await window.DirnexApi.login(username, pass);
          errBox.style.display = "none";
          showAdminShell(res.user);
        } catch (err) {
          errBox.textContent = err.message || "Identifiant ou mot de passe invalide.";
          errBox.style.display = "block";
        }
      });
    }

    var logout = async function () {
      try { await window.DirnexApi.logout(); } catch (e) { /* ignore */ }
      var pop = document.getElementById("profilePopover");
      if (pop) pop.hidden = true;
      showLoginScreen();
    };
    document.getElementById("sidebarLogoutBtn").addEventListener("click", logout);
    document.getElementById("profileLogoutBtn").addEventListener("click", logout);
    var cpBtn = document.getElementById("profileChangePwBtn");
    if (cpBtn) {
      cpBtn.addEventListener("click", function () {
        var pop = document.getElementById("profilePopover");
        if (pop) pop.hidden = true;
        openPasswordModal();
      });
    }

    document.querySelectorAll(".sidebar-nav .nav-item[data-view]").forEach(function (btn) {
      btn.addEventListener("click", function () { navigateTo(btn.getAttribute("data-view")); });
    });
    document.getElementById("toggleSiteGroup").addEventListener("click", function () {
      document.getElementById("siteGroupChildren").classList.toggle("collapsed");
    });

    var sidebarToggle = document.getElementById("sidebarToggleBtn");
    var sidebar = document.getElementById("adminSidebar");
    var backdrop = document.getElementById("sidebarBackdrop");
    sidebarToggle.addEventListener("click", function () { sidebar.classList.toggle("open"); backdrop.classList.toggle("open"); });
    backdrop.addEventListener("click", function () { sidebar.classList.remove("open"); backdrop.classList.remove("open"); });

    var notifBtn = document.getElementById("notifBtn");
    var notifPop = document.getElementById("notifPopover");
    var profileBtn = document.getElementById("profileBtn");
    var profilePop = document.getElementById("profilePopover");

    notifBtn.addEventListener("click", function (e) { e.stopPropagation(); profilePop.hidden = true; notifPop.hidden = !notifPop.hidden; });
    profileBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      notifPop.hidden = true;
      profilePop.hidden = !profilePop.hidden;
      profileBtn.setAttribute("aria-expanded", profilePop.hidden ? "false" : "true");
    });
    document.addEventListener("click", function (e) {
      if (!notifPop.contains(e.target) && e.target !== notifBtn) notifPop.hidden = true;
      if (!profilePop.contains(e.target) && e.target !== profileBtn) profilePop.hidden = true;
    });
    document.querySelectorAll("[data-jump-view]").forEach(function (btn) {
      btn.addEventListener("click", function () { notifPop.hidden = true; profilePop.hidden = true; navigateTo(btn.getAttribute("data-jump-view")); });
    });
    document.getElementById("markAllReadBtn").addEventListener("click", async function () {
      try { await window.DirnexApi.markAllNotificationsRead(); renderCurrentView(); } catch (err) { handleApiError(err); }
    });
    document.getElementById("globalSearchInput").addEventListener("input", function (e) {
      currentSearch = e.target.value.trim();
      if (currentView === "dashboard" && currentSearch.length > 0) {
        navigateTo("quotes");
        return;
      }
      renderCurrentView();
    });
    window.addEventListener("dirnex:theme-changed", function () {
      if (currentUser && currentView === "cms") renderCurrentView();
    });

    initSession();
  });
})();
