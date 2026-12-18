// AideIQ browser demo. Stands in for the API so the real app can run from a link.
// Made up data only, kept in this browser. Mirrors the rules in api/src/reports.
(function () {
  var BASE = "https://demo.aideiq.invalid";
  var KEY = "aideiq-demo-v1";
  var LEVELS = ["A+", "A", "B"];
  var TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
  var CODE = /^[A-Z]{2}\d{3}$/;
  var HOUSE = "house-1";
  // The demo has one house, so the app never asks which one.
  var HOUSES = [{ id: HOUSE, name: "Maple House (demo)" }];
  var USERS = [
    { id: "u-sup", display_name: "Demo Supervisor", role: "supervisor", email: "supervisor@demo.aideiq.app" },
    { id: "u-dsp1", display_name: "Demo DSP One", role: "staff", email: "dsp1@demo.aideiq.app" },
    { id: "u-dsp2", display_name: "Demo DSP Two", role: "staff", email: "dsp2@demo.aideiq.app" },
  ];
  var CLIENTS = [
    { id: "c-ab", agency_client_id: "DEMO-001", initials: "A.B." },
    { id: "c-cd", agency_client_id: "DEMO-002", initials: "C.D." },
  ];

  function njToday() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  }
  function incidentInstant(date, time) {
    var asUtc = new Date(date + "T" + time + ":00Z");
    var parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(asUtc);
    var get = function (t) { return Number(parts.find(function (p) { return p.type === t; }).value); };
    var shown = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
    return new Date(asUtc.getTime() - (shown - asUtc.getTime()));
  }

  function seed() {
    var today = njToday();
    var now = new Date().toISOString();
    return {
      seq: 1,
      reports: [{
        id: "r-demo-1", client_id: "c-ab", created_by: "u-dsp2", residence_id: HOUSE, status: "submitted",
        fields: {
          incident_date: today, incident_time: "06:40", location: "Hallway", incident_type: "Injury",
          description: "The individual tripped on the hallway rug on the way to the bathroom and landed on her left knee.",
          actions_taken: "Helped her sit up, checked the knee, applied ice for 15 minutes and told the house nurse.",
          injury_occurred: true, injury_level: "minor", injury_description: "Small red mark on the left knee, no swelling.",
          medical_attention: false, called_911: false, law_enforcement_notified: false,
          guardian_notified_at: incidentInstant(today, "07:15").toISOString(), guardian_notified_by: "phone",
        },
        transcript: "At about twenty to seven this morning A.B. tripped on the hallway rug on her way to the bathroom and landed on her left knee. I helped her sit up, checked the knee and put ice on it for fifteen minutes, and told the house nurse. Small red mark, no swelling. Nobody needed a doctor. I called her guardian at quarter past seven.",
        return_reason: null, suggested_level: "B", confirmed_level: null,
        submitted_at: now, approved_at: null, approved_by: null, created_at: now, updated_at: now,
      }],
    };
  }

  var mem = null;
  function load() {
    if (mem) return mem;
    try { var raw = localStorage.getItem(KEY); if (raw) mem = JSON.parse(raw); } catch (e) {}
    if (!mem) mem = seed();
    return mem;
  }
  function persist() { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) {} }
  window.aideiqDemoReset = function () {
    try { localStorage.removeItem(KEY); } catch (e) {}
    mem = null;
    location.reload();
  };

  var ALWAYS = ["incident_date", "incident_time", "location", "incident_type", "description", "actions_taken", "injury_occurred", "medical_attention"];
  function missingForSubmit(f) {
    var m = ALWAYS.filter(function (k) { return f[k] === undefined; });
    if (f.injury_occurred === true) {
      if (!f.injury_level) m.push("injury_level");
      if (!f.injury_description) m.push("injury_description");
    }
    return m;
  }
  function missingForApproval(f) {
    var m = missingForSubmit(f);
    if (!f.ddd_code) m.push("ddd_code");
    if (!f.guardian_notified_at) m.push("guardian_notified_at");
    if (!f.guardian_notified_by) m.push("guardian_notified_by");
    return m;
  }
  function warnings(f) {
    if (!f.incident_date || !f.incident_time) return [];
    var deadline = incidentInstant(f.incident_date, f.incident_time).getTime() + 120 * 60000;
    if (f.guardian_notified_at) return new Date(f.guardian_notified_at).getTime() > deadline ? ["guardian_notice_over_2_hours"] : [];
    return Date.now() > deadline ? ["guardian_notice_over_2_hours", "guardian_not_yet_notified"] : ["guardian_not_yet_notified"];
  }
  function present(r) {
    var out = JSON.parse(JSON.stringify(r));
    delete out.residence_id;
    out.missing_fields = r.status === "submitted" ? missingForApproval(r.fields) : missingForSubmit(r.fields);
    out.warnings = r.status === "approved" && !r.fields.guardian_notified_at ? [] : warnings(r.fields);
    return out;
  }
  function canView(u, r) {
    if (u.role === "staff") return r.created_by === u.id && (r.status === "draft" || r.status === "returned");
    return r.status !== "draft";
  }
  function canEdit(u, r) {
    if (u.role === "staff") return r.created_by === u.id && (r.status === "draft" || r.status === "returned");
    return r.status === "submitted";
  }

  function fail(status, code, message, details) { return { status: status, body: { error: { code: code, message: message, details: details } } }; }
  function ok(body, status) { return { status: status || 200, body: body }; }

  // Same checks the API applies to typed answers.
  function badValue(k, v) {
    if (typeof v === "string" && !v.trim() && k !== "guardian_notified_at") return true;
    if ((k === "incident_time" || k === "discovered_time") && !TIME.test(v)) return true;
    if (k === "ddd_code" && !CODE.test(v)) return true;
    return false;
  }

  function distanceM(aLat, aLng, bLat, bLng) {
    var rad = function (d) { return (d * Math.PI) / 180; };
    var h = Math.pow(Math.sin(rad(bLat - aLat) / 2), 2) + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.pow(Math.sin(rad(bLng - aLng) / 2), 2);
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }
  function houseView(s) {
    var h = s.house || {};
    return { id: HOUSE, name: "Maple House (demo)", latitude: h.lat == null ? null : h.lat, longitude: h.lng == null ? null : h.lng, radius_m: h.radius || 150 };
  }

  function route(method, path, body, auth, where) {
    var s = load();
    if (path === "/health") return ok({ ok: true });
    if (path === "/dev/users" && method === "GET") return ok({ users: USERS });
    if (path === "/dev/token" && method === "POST") {
      var found = USERS.find(function (u) { return u.id === (body && body.user_id); });
      return found ? ok({ token: "demo." + found.id }) : fail(404, "not_found", "No such user");
    }

    if (path === "/auth/login" && method === "POST") {
      var who = USERS.find(function (u) { return u.email === String((body && body.email) || "").trim().toLowerCase(); });
      var pw = who && ((s.passwords && s.passwords[who.id]) || "aideiq-demo-2026");
      if (!who || !body || body.password !== pw) return fail(401, "bad_credentials", "That email and password don't match.");
      return ok({ token: "demo." + who.id, residence_id: HOUSE, residences: HOUSES });
    }

    var user = USERS.find(function (u) { return auth === "Bearer demo." + u.id; });
    if (!user) return fail(401, "unauthorized", "Sign in again");

    // Same rule as the real server: staff must be at the house once its location is set.
    if (user.role === "staff" && s.house && s.house.lat != null) {
      var parts = String(where || "").split(",").map(Number);
      if (parts.length !== 3 || parts.some(isNaN)) return fail(403, "location_needed", "AideIQ needs your location to check you're at Maple House (demo).");
      if (parts[2] > 500) return fail(403, "location_unclear", "Your phone can't pin down where you are.");
      var d = distanceM(parts[0], parts[1], s.house.lat, s.house.lng);
      if (d - Math.min(parts[2], 100) > s.house.radius) {
        var far = d < 1000 ? "about " + Math.round(d / 10) * 10 + " meters" : "about " + (d / 1609.34).toFixed(1) + " miles";
        return fail(403, "off_site", "You can only use AideIQ at Maple House (demo). You're " + far + " away.");
      }
    }

    if (path === "/me") return ok({ id: user.id, role: user.role, display_name: user.display_name, residence_id: HOUSE, house_name: HOUSES[0].name, residences: HOUSES, voice_enabled: false });
    if (path === "/clients") return ok({ clients: CLIENTS });
    if (path === "/residence" || path === "/residence/location") {
      if (user.role !== "supervisor") return fail(403, "forbidden", "Not allowed");
      if (method === "PUT") {
        if (!body || body.accuracy_m > 100) return fail(400, "invalid_request", "Location isn't precise enough to set the house.");
        s.house = { lat: body.latitude, lng: body.longitude, radius: body.radius_m || 150 };
        persist();
      } else if (method === "DELETE") {
        s.house = null;
        persist();
      }
      return ok(houseView(s));
    }
    if (path === "/me/password" && method === "POST") {
      var currentPw = (s.passwords && s.passwords[user.id]) || "aideiq-demo-2026";
      if (!body || body.current_password !== currentPw) return fail(401, "bad_credentials", "Your current password isn't right.");
      if (!body.new_password || body.new_password.length < 12) return fail(400, "invalid_request", "The new password needs at least 12 characters.");
      s.passwords = s.passwords || {};
      s.passwords[user.id] = body.new_password;
      persist();
      return ok({ ok: true });
    }
    if (path === "/staff") {
      if (user.role !== "supervisor") return fail(403, "forbidden", "Not allowed");
      return ok({ staff: USERS.filter(function (u) { return u.role === "staff"; }).map(function (u) { return { id: u.id, display_name: u.display_name }; }) });
    }

    var m = /^\/reports(?:\/([^/?]+))?(?:\/(submit|return|approve|pdf))?(?:\?.*)?$/.exec(path);
    if (!m) return fail(404, "not_found", "Not found");
    var id = m[1], action = m[2];

    if (!id && method === "GET") {
      var list = s.reports.filter(function (r) { return canView(user, r); })
        .sort(function (a, b) { return b.updated_at.localeCompare(a.updated_at); });
      return ok({ reports: list.map(present) });
    }
    if (!id && method === "POST") {
      if (user.role !== "staff") return fail(403, "forbidden", "Not allowed");
      if (!CLIENTS.some(function (c) { return c.id === (body && body.client_id); })) return fail(400, "unknown_client", "Client is not in your residence");
      var now = new Date().toISOString();
      var r = {
        id: "r-" + Date.now() + "-" + s.seq++, client_id: body.client_id, created_by: user.id, residence_id: HOUSE, status: "draft",
        fields: body.fields || {}, transcript: null, return_reason: null, suggested_level: null, confirmed_level: null,
        submitted_at: null, approved_at: null, approved_by: null, created_at: now, updated_at: now,
      };
      s.reports.push(r); persist();
      return ok(present(r), 201);
    }

    var rep = s.reports.find(function (x) { return x.id === id; });
    if (!rep || !canView(user, rep)) return fail(404, "not_found", "Not found");
    var stamp = function () { rep.updated_at = new Date().toISOString(); persist(); };

    if (!action && method === "GET") return ok(present(rep));
    if (action === "pdf") return fail(501, "not_in_demo", "PDF export runs on the real AideIQ server, so it isn't in this demo.");
    if (!action && method === "PATCH") {
      if (!canEdit(user, rep)) return fail(409, "not_editable", "Report is " + rep.status);
      var fields = (body && body.fields) || {};
      var bad = Object.keys(fields).filter(function (k) { return fields[k] !== null && badValue(k, fields[k]); });
      if (bad.length) return fail(400, "invalid_request", "Request did not pass validation", bad.map(function (k) { return { path: "fields." + k, message: "invalid" }; }));
      Object.keys(fields).forEach(function (k) { if (fields[k] === null) delete rep.fields[k]; else rep.fields[k] = fields[k]; });
      stamp();
      return ok(present(rep));
    }
    if (action === "submit") {
      if (user.role !== "staff") return fail(403, "forbidden", "Not allowed");
      var miss = missingForSubmit(rep.fields);
      if (miss.length) return fail(422, "missing_fields", "Report is missing required fields", { missing: miss });
      rep.status = "submitted"; rep.submitted_at = new Date().toISOString(); rep.return_reason = null; stamp();
      return ok({ id: rep.id, status: rep.status, submitted_at: rep.submitted_at });
    }
    if (action === "return") {
      if (user.role !== "supervisor") return fail(403, "forbidden", "Not allowed");
      if (rep.status !== "submitted") return fail(409, "bad_status", "Report is " + rep.status);
      var reason = body && typeof body.reason === "string" ? body.reason.trim() : "";
      if (!reason) return fail(400, "invalid_request", "A reason is required");
      rep.status = "returned"; rep.return_reason = reason; stamp();
      return ok(present(rep));
    }
    if (action === "approve") {
      if (user.role !== "supervisor") return fail(403, "forbidden", "Not allowed");
      if (rep.status !== "submitted") return fail(409, "bad_status", "Report is " + rep.status);
      if (LEVELS.indexOf(body && body.confirmed_level) < 0) return fail(400, "invalid_request", "Pick A+, A or B");
      var missA = missingForApproval(rep.fields);
      if (missA.length) return fail(422, "missing_fields", "Report is missing required fields", { missing: missA });
      rep.status = "approved"; rep.confirmed_level = body.confirmed_level; rep.approved_by = user.id; rep.approved_at = new Date().toISOString(); stamp();
      return ok(present(rep));
    }
    return fail(404, "not_found", "Not found");
  }

  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = typeof input === "string" ? input : input.url;
    if (url.indexOf(BASE) !== 0) return realFetch(input, init);
    init = init || {};
    var headers = init.headers || {};
    var auth = headers.Authorization || headers.authorization;
    var body = null;
    try { body = init.body ? JSON.parse(init.body) : null; } catch (e) {}
    var res;
    var where = headers["X-AideIQ-Location"] || headers["x-aideiq-location"];
    try { res = route((init.method || "GET").toUpperCase(), url.slice(BASE.length), body, auth, where); }
    catch (e) { res = fail(500, "internal", "Something went wrong"); }
    return new Promise(function (resolve) {
      setTimeout(function () {
        resolve(new Response(JSON.stringify(res.body), { status: res.status, headers: { "content-type": "application/json" } }));
      }, 120);
    });
  };
})();
