(function (global) {
  "use strict";

  var publicBootstrapPromise = null;

  async function request(method, path, body) {
    var opts = {
      method: method,
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" }
    };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    var res = await fetch(path, opts);
    var json = {};
    try {
      json = await res.json();
    } catch (e) {
      json = {};
    }
    if (!res.ok) {
      var err = new Error(json.error || "Erreur serveur (" + res.status + ")");
      err.status = res.status;
      throw err;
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
