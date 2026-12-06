(function () {
  "use strict";

  var bootstrapPromise = window.DirnexApi ? window.DirnexApi.bootstrap() : null;

  // Keep browser address bar clean (hide .html and /frontend/ when hosted over HTTP/HTTPS)
  if (window.location.protocol === "http:" || window.location.protocol === "https:") {
    var curPath = window.location.pathname || "/";
    var cleanPath = curPath;
    if (cleanPath.indexOf("/frontend/") === 0) {
      cleanPath = cleanPath.slice("/frontend".length) || "/";
    }
    if (cleanPath === "/index.html" || cleanPath === "/index") {
      cleanPath = "/";
    } else if (cleanPath.slice(-5).toLowerCase() === ".html") {
      cleanPath = cleanPath.slice(0, -5) || "/";
    }
    if (cleanPath !== curPath && window.history && typeof window.history.replaceState === "function") {
      window.history.replaceState(null, "", cleanPath + window.location.search + window.location.hash);
    }
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function applyImageSettings(settings) {
    if (!settings) return;
    var heroEl = document.querySelector(".hero");
    if (heroEl) {
      if (settings.heroHeight) heroEl.style.minHeight = settings.heroHeight;
      if (settings.heroPosition) heroEl.style.backgroundPosition = settings.heroPosition;
    }

    document.querySelectorAll(".card img, .service-card img, .media-item img").forEach(function (img) {
      if (settings.cardImageHeight) img.style.height = settings.cardImageHeight;
      if (settings.cardImageFit) img.style.objectFit = settings.cardImageFit;
      if (settings.cardImagePosition) img.style.objectPosition = settings.cardImagePosition;
    });

    var aboutImg = document.querySelector(".about-image-block img");
    if (aboutImg && settings.aboutImageHeight) {
      aboutImg.style.height = settings.aboutImageHeight;
      aboutImg.style.objectFit = settings.cardImageFit || "cover";
      aboutImg.style.objectPosition = settings.cardImagePosition || "center center";
    }
  }

  document.addEventListener("DOMContentLoaded", async function () {
    var hamburger = document.getElementById("hamburger");
    var menu = document.getElementById("menu");
    if (hamburger && menu) {
      var toggleMenu = function () {
        hamburger.classList.toggle("open");
        menu.classList.toggle("active");
      };
      var closeMenu = function () {
        hamburger.classList.remove("open");
        menu.classList.remove("active");
      };
      hamburger.addEventListener("click", function (e) {
        e.stopPropagation();
        toggleMenu();
      });
      hamburger.addEventListener("keydown", function (event) {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          toggleMenu();
        }
      });
      menu.querySelectorAll("a").forEach(function (link) {
        link.addEventListener("click", closeMenu);
      });
      document.addEventListener("click", function (e) {
        if (menu.classList.contains("active") && !menu.contains(e.target) && !hamburger.contains(e.target)) {
          closeMenu();
        }
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape") closeMenu();
      });
    }

    if (!window.DirnexApi) return;

    try {
      var visitorId = "";
      try {
        visitorId = localStorage.getItem("dirnex_visitor_id") || "";
        if (!visitorId) {
          visitorId = "v-" + Math.random().toString(36).slice(2, 10) + "-" + Date.now().toString(36);
          localStorage.setItem("dirnex_visitor_id", visitorId);
        }
      } catch (err) {
        visitorId = "anon";
      }
      window.DirnexApi.recordVisit(window.location.pathname || "/", visitorId).catch(function () {});

      var data = await (bootstrapPromise || window.DirnexApi.bootstrap());

      // Hydrate all [data-cms="page.key"] elements across every public page
      if (data.cms) {
        document.querySelectorAll("[data-cms]").forEach(function (el) {
          var path = el.getAttribute("data-cms") || "";
          var parts = path.split(".");
          if (parts.length === 2) {
            var val = data.cms[parts[0]] && data.cms[parts[0]][parts[1]];
            if (val) el.textContent = val;
          }
        });

        var heroSection = document.querySelector(".hero[data-cms-hero-bg]");
        if (heroSection && data.cms.home && data.cms.home.heroImage) {
          heroSection.style.backgroundImage = 'var(--bg-hero-overlay), url("' + data.cms.home.heroImage + '")';
        }
      }

      // Hydrate home page dynamic previews from SQLite so admin updates reflect immediately
      var homeServicesGrid = document.getElementById("homeServicesGrid");
      if (homeServicesGrid && Array.isArray(data.services) && data.services.length) {
        homeServicesGrid.innerHTML = data.services.map(function (srv) {
          var isIt = (srv.category || "").toLowerCase().indexOf("informatique") !== -1;
          var extLink = srv.link_url
            ? '<div style="margin-top:0.85rem;display:flex;gap:12px;flex-wrap:wrap;">' +
              '<a href="services.html' + (isIt ? "#informatique" : "") + '" class="link-arrow">Détails du service <i class="fa-solid fa-arrow-right"></i></a>' +
              '<a href="' + esc(srv.link_url) + '" target="_blank" rel="noopener noreferrer" class="link-arrow">Visiter le site informatique <i class="fa-solid fa-arrow-up-right-from-square"></i></a>' +
              "</div>"
            : '<div style="margin-top:0.75rem;"><a href="services.html" class="link-arrow">En savoir plus <i class="fa-solid fa-arrow-right"></i></a></div>';
          return (
            '<article class="service-card">' +
            '<i class="fa-solid ' + esc(srv.icon || "fa-helmet-safety") + '" aria-hidden="true"></i>' +
            "<h3>" + esc(srv.title) + "</h3>" +
            "<p>" + esc(srv.description) + "</p>" +
            extLink +
            "</article>"
          );
        }).join("");
      }

      var homeRealGrid = document.getElementById("homeRealisationsGrid");
      if (homeRealGrid && Array.isArray(data.realisations) && data.realisations.length) {
        homeRealGrid.innerHTML = data.realisations.slice(0, 3).map(function (item) {
          return (
            '<article class="card">' +
            '<img src="' + esc(item.image) + '" alt="' + esc(item.title) + '" loading="lazy" decoding="async">' +
            '<div class="card-body">' +
            '<div class="card-meta">' +
            '<span class="tag-pill">' + esc(item.category) + "</span>" +
            "<span>" + esc(item.location) + "</span>" +
            "</div>" +
            "<h3>" + esc(item.title) + "</h3>" +
            "<p>" + esc(item.summary) + "</p>" +
            "</div></article>"
          );
        }).join("");
      }

      // Render any custom content or image blocks added from the Admin CMS
      var pathName = (window.location.pathname.split("/").pop() || "index.html").toLowerCase();
      var pageMap = {
        "": "home",
        "index": "home",
        "index.html": "home",
        "about": "about",
        "about.html": "about",
        "services": "services",
        "services.html": "services",
        "realisations": "realisations",
        "realisations.html": "realisations",
        "methode": "methode",
        "methode.html": "methode",
        "actualites": "actualites",
        "actualites.html": "actualites",
        "contact": "contact",
        "contact.html": "contact"
      };
      var currentPageId = pageMap[pathName];
      var customList = (data.customBlocks && currentPageId && data.customBlocks[currentPageId]) || [];
      var mainEl = document.querySelector("main");
      if (mainEl && customList.length) {
        var wrap = document.getElementById("dirnexCustomBlocks");
        if (!wrap) {
          wrap = document.createElement("section");
          wrap.id = "dirnexCustomBlocks";
          wrap.className = "content-section";
          var cta = mainEl.querySelector(".cta-section");
          if (cta) mainEl.insertBefore(wrap, cta);
          else mainEl.appendChild(wrap);
        }
        wrap.innerHTML =
          '<div class="container"><div class="card-grid three-columns">' +
          customList.map(function (blk) {
            if (blk.type === "image") {
              return '<article class="card"><img src="' + esc(blk.value) + '" alt="' + esc(blk.label) + '" loading="lazy" decoding="async"><div class="card-body"><h3>' + esc(blk.label) + "</h3></div></article>";
            }
            return '<article class="card"><div class="card-body"><h3>' + esc(blk.label) + "</h3><p>" + esc(blk.value) + "</p></div></article>";
          }).join("") +
          "</div></div>";
      }

      // Hydrate global settings across headers, logos, SEO, image styles, and footers
      if (data.settings) {
        document.querySelectorAll("[data-setting]").forEach(function (el) {
          var key = el.getAttribute("data-setting");
          if (key && data.settings[key]) {
            el.textContent = data.settings[key];
          }
        });

        if (currentPageId === "home" && data.settings.seoTitle) {
          document.title = data.settings.seoTitle;
        }
        if (currentPageId === "home" && data.settings.seoDescription) {
          var metaDesc = document.querySelector('meta[name="description"]');
          if (metaDesc) metaDesc.setAttribute("content", data.settings.seoDescription);
        }

        if (data.settings.logoUrl) {
          document.querySelectorAll(".brand img").forEach(function (img) {
            img.src = data.settings.logoUrl;
          });
          if (data.settings.logoUrl !== "assets/images/dirnex.JPG") {
            var iconLink = document.querySelector('link[rel="icon"]');
            if (iconLink) iconLink.href = data.settings.logoUrl;
          }
        }

        applyImageSettings(data.settings);
      }

      // Re-apply image styles if another page script populates cards asynchronously
      window.addEventListener("dirnex:cards-rendered", function () {
        if (data && data.settings) applyImageSettings(data.settings);
      });
    } catch (e) {
      /* keep static fallback text if offline */
    }
  });
})();
