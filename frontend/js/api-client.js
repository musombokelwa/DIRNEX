(function (global) {
  "use strict";

  var publicBootstrapPromise = null;
  var TOKEN_KEY = "dirnex_session_token";

  function getApiBase() {
    if (global.DIRNEX_API_BASE) {
      return String(global.DIRNEX_API_BASE).replace(/\/+$/, "");
    }
    var meta = global.document && global.document.querySelector('meta[name="dirnex-api-base"]');
    if (meta && meta.content) {
      return String(meta.content).trim().replace(/\/+$/, "");
    }
    try {
      var saved = global.localStorage && global.localStorage.getItem("dirnex_api_base");
      if (saved) return String(saved).trim().replace(/\/+$/, "");
    } catch (e) {
      /* ignore */
    }
    return "";
  }

  function getToken() {
    try {
      return (global.sessionStorage && global.sessionStorage.getItem(TOKEN_KEY)) || "";
    } catch (e) {
      return "";
    }
  }

  function setToken(tok) {
    try {
      if (!global.sessionStorage) return;
      if (tok) global.sessionStorage.setItem(TOKEN_KEY, tok);
      else global.sessionStorage.removeItem(TOKEN_KEY);
    } catch (e) {
      /* ignore */
    }
  }

  async function request(method, path, body) {
    var apiBase = getApiBase();
    var headers = { Accept: "application/json" };
    var tok = getToken();
    if (tok) {
      headers["X-Session-Token"] = tok;
    }
    var opts = {
      method: method,
      credentials: apiBase ? "include" : "same-origin",
      cache: "no-store",
      headers: headers
    };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    var res = await fetch(apiBase + path, opts);
    var json = {};
    try {
      json = await res.json();
    } catch (e) {
      json = {};
    }
    if (!res.ok) {
      if (res.status === 401) setToken("");
      var err = new Error(json.error || "Erreur serveur (" + res.status + ")");
      err.status = res.status;
      err.payload = json;
      throw err;
    }
    if (path === "/api/login" && json && json.token) {
      setToken(json.token);
    }
    if (path === "/api/logout") {
      setToken("");
    }
    if (json && json.data) {
      if (json.mailStatus !== undefined) json.data.mailStatus = json.mailStatus;
      if (json.mailDetail !== undefined) json.data.mailDetail = json.mailDetail;
      if (json.added !== undefined) json.data.added = json.added;
      global.dispatchEvent(new CustomEvent("dirnex:data-changed", { detail: json.data }));
      return json.data;
    }
    return json;
  }

  global.DirnexApi = {
    getApiBase: getApiBase,
    bootstrap: function (forceFresh) {
      if (!forceFresh && publicBootstrapPromise) {
        return publicBootstrapPromise;
      }
      publicBootstrapPromise = request("GET", "/api/bootstrap").catch(function (err) {
        publicBootstrapPromise = null;
        throw err;
      });
      return publicBootstrapPromise;
    },
    adminBootstrap: function () {
      return request("GET", "/api/admin/bootstrap");
    },
    me: function () {
      return request("GET", "/api/me");
    },
    login: function (username, password) {
      return request("POST", "/api/login", { username: username, password: password });
    },
    logout: function () {
      return request("POST", "/api/logout");
    },
    changePassword: function (currentPassword, newPassword) {
      return request("PUT", "/api/me/password", { currentPassword: currentPassword, newPassword: newPassword });
    },
    updateCmsPage: function (pageId, payload) {
      return request("PUT", "/api/cms/" + encodeURIComponent(pageId), payload);
    },
    addCmsBlock: function (pageId, payload) {
      return request("POST", "/api/cms/" + encodeURIComponent(pageId), payload);
    },
    deleteCmsBlock: function (pageId, blockKey) {
      return request("DELETE", "/api/cms/" + encodeURIComponent(pageId) + "/" + encodeURIComponent(blockKey));
    },
    updatePage: function (pageId, payload) {
      return request("PUT", "/api/pages/" + encodeURIComponent(pageId), payload);
    },
    updateSettings: function (payload) {
      return request("PUT", "/api/settings", payload);
    },
    createQuote: function (payload) {
      return request("POST", "/api/quotes", payload);
    },
    recordVisit: function (page, visitorId) {
      return request("POST", "/api/visit", { page: page || "/", visitorId: visitorId || "" });
    },
    validateReviewCode: function (code) {
      return request("POST", "/api/review/validate", { code: code || "" });
    },
    submitReview: function (payload) {
      return request("POST", "/api/review/submit", payload || {});
    },
    createReviewCode: function (payload) {
      return request("POST", "/api/review-codes", payload || {});
    },
    revokeReviewCode: function (id) {
      return request("DELETE", "/api/review-codes/" + encodeURIComponent(id));
    },
    updateQuoteStatus: function (id, status) {
      return request("PATCH", "/api/quotes/" + encodeURIComponent(id), { status: status });
    },
    replyToQuote: function (id, payload) {
      return request("POST", "/api/quotes/" + encodeURIComponent(id) + "/reply", payload);
    },
    createItem: function (resource, payload) {
      return request("POST", "/api/" + resource, payload);
    },
    updateItem: function (resource, id, payload) {
      return request("PUT", "/api/" + resource + "/" + encodeURIComponent(id), payload);
    },
    toggleItem: function (resource, id) {
      return request("PATCH", "/api/" + resource + "/" + encodeURIComponent(id) + "/toggle");
    },
    deleteItem: function (resource, id) {
      return request("DELETE", "/api/" + resource + "/" + encodeURIComponent(id));
    },
    markAllNotificationsRead: function () {
      return request("PATCH", "/api/notifications/read-all");
    },
    addGalleryItem: function (payload) {
      return request("POST", "/api/gallery", payload);
    },
    deleteGalleryItem: function (file) {
      return request("DELETE", "/api/gallery", { file: file });
    },
    restoreTrashItem: function (id) {
      return request("POST", "/api/trash/" + encodeURIComponent(id) + "/restore");
    },
    purgeTrashItem: function (id) {
      return request("DELETE", "/api/trash/" + encodeURIComponent(id));
    },
    emptyTrash: function () {
      return request("DELETE", "/api/trash");
    },
    resetDatabase: function () {
      publicBootstrapPromise = null;
      return request("POST", "/api/reset");
    }
  };
})(window);
