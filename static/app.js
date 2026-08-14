/* Law Firm Practice Management System — frontend SPA (vanilla JS) */
"use strict";

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

const $ = (sel, root = document) => root.querySelector(sel);

function esc(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function money(n) {
  const v = Number(n || 0);
  return "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function hrs(n) {
  return Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

function fmtDate(s) {
  if (!s) return "—";
  const d = new Date(s.length <= 10 ? s + "T00:00:00" : s.replace(" ", "T"));
  if (isNaN(d)) return esc(s);
  return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function toast(msg, kind = "ok") {
  const el = $("#toast");
  el.textContent = msg;
  el.className = "toast " + kind;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add("hidden"), 3000);
}

// ---------------------------------------------------------------------------
// API client
// ---------------------------------------------------------------------------

let currentUser = null;

async function api(path, method = "GET", body) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const res = await fetch("/api" + path, opts);
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch (_) { data = { error: text }; }
  }
  if (res.status === 401 && !path.startsWith("/auth/")) {
    // Session expired or missing — drop back to the login screen.
    currentUser = null;
    renderLogin("Your session has expired. Please sign in again.");
    throw new Error("Not authenticated");
  }
  if (!res.ok) {
    throw new Error((data && data.error) || `Request failed (${res.status})`);
  }
  return data;
}

// ---------------------------------------------------------------------------
// Modal + form helpers
// ---------------------------------------------------------------------------

function openModal(title, bodyHtml, footHtml, wide = false) {
  const overlay = $("#modal-overlay");
  const modal = $("#modal");
  modal.className = "modal" + (wide ? " wide" : "");
  modal.innerHTML = `
    <div class="modal-head">
      <h2>${esc(title)}</h2>
      <button class="modal-close" data-close>&times;</button>
    </div>
    <div class="modal-body">${bodyHtml}</div>
    ${footHtml ? `<div class="modal-foot">${footHtml}</div>` : ""}`;
  overlay.classList.remove("hidden");
  modal.querySelectorAll("[data-close]").forEach((b) => (b.onclick = closeModal));
  overlay.onclick = (e) => { if (e.target === overlay) closeModal(); };
}

function closeModal() {
  $("#modal-overlay").classList.add("hidden");
  $("#modal").innerHTML = "";
}

function field(label, name, opts = {}) {
  const { type = "text", value = "", placeholder = "", required = false } = opts;
  const req = required ? " required" : "";
  return `<div class="field">
    <label for="f_${name}">${esc(label)}${required ? " *" : ""}</label>
    <input id="f_${name}" name="${name}" type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}"${req} />
  </div>`;
}

function textarea(label, name, value = "", ph = "") {
  return `<div class="field">
    <label for="f_${name}">${esc(label)}</label>
    <textarea id="f_${name}" name="${name}" placeholder="${esc(ph)}">${esc(value)}</textarea>
  </div>`;
}

function select(label, name, options, value = "") {
  const opts = options
    .map((o) => {
      const val = typeof o === "object" ? o.value : o;
      const lbl = typeof o === "object" ? o.label : o;
      const sel = String(val) === String(value) ? " selected" : "";
      return `<option value="${esc(val)}"${sel}>${esc(lbl)}</option>`;
    })
    .join("");
  return `<div class="field">
    <label for="f_${name}">${esc(label)}</label>
    <select id="f_${name}" name="${name}">${opts}</select>
  </div>`;
}

function formData(root) {
  const data = {};
  root.querySelectorAll("input, select, textarea").forEach((el) => {
    if (el.type === "checkbox") data[el.name] = el.checked;
    else data[el.name] = el.value;
  });
  return data;
}

function badge(status) {
  return `<span class="badge ${esc(status)}">${esc(status)}</span>`;
}

function empty(icon, msg) {
  return `<div class="empty"><div class="big">${icon}</div>${esc(msg)}</div>`;
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

const view = $("#view");

// --- Dashboard -------------------------------------------------------------

async function renderDashboard() {
  const s = await api("/stats");
  const stat = (label, value, cls = "") =>
    `<div class="stat"><div class="label">${label}</div><div class="value ${cls}">${value}</div></div>`;

  const recentMatters = s.recent_matters.length
    ? `<table><thead><tr><th>Matter</th><th>Client</th><th>Status</th></tr></thead><tbody>${s.recent_matters
        .map(
          (m) => `<tr class="clickable" data-goto="#/matters/${m.id}">
            <td><span class="link">${esc(m.title)}</span></td>
            <td>${esc(m.client_name || "")}</td>
            <td>${badge(m.status)}</td></tr>`
        )
        .join("")}</tbody></table>`
    : empty("⚖", "No matters yet.");

  const recentTime = s.recent_time.length
    ? `<table><thead><tr><th>Date</th><th>Matter</th><th class="num">Hours</th></tr></thead><tbody>${s.recent_time
        .map(
          (t) => `<tr><td>${fmtDate(t.entry_date)}</td><td>${esc(t.matter_title)}</td>
            <td class="num mono">${hrs(t.hours)}</td></tr>`
        )
        .join("")}</tbody></table>`
    : empty("⏱", "No time logged yet.");

  view.innerHTML = `
    <div class="page-head"><div><h1>Dashboard</h1><p>Firm-wide overview</p></div></div>
    <div class="stat-grid">
      ${stat("Clients", s.clients)}
      ${stat("Open Matters", s.matters_open + ` <span class="muted" style="font-size:15px;">/ ${s.matters_total}</span>`)}
      ${stat("Hours Logged", hrs(s.hours_logged), "accent")}
      ${stat("Unbilled Work", money(s.unbilled_amount), "money")}
      ${stat("Outstanding", money(s.outstanding_amount), "red")}
      ${stat("Collected", money(s.paid_amount), "green")}
    </div>
    <div class="detail-grid" style="grid-template-columns: 1fr 1fr;">
      <div class="panel"><div class="panel-head">Recent Matters</div><div class="panel-body">${recentMatters}</div></div>
      <div class="panel"><div class="panel-head">Recent Time Entries</div><div class="panel-body">${recentTime}</div></div>
    </div>`;

  view.querySelectorAll("[data-goto]").forEach((r) => (r.onclick = () => (location.hash = r.dataset.goto)));
}

// --- Clients ---------------------------------------------------------------

async function renderClients() {
  const q = clientSearch.value || "";
  const clients = await api("/clients" + (q ? "?q=" + encodeURIComponent(q) : ""));
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Clients</h1><p>${clients.length} client${clients.length === 1 ? "" : "s"}</p></div>
      <button class="btn" id="new-client">+ New Client</button>
    </div>
    <div class="toolbar">
      <input class="search" id="client-search" type="search" placeholder="Search name, company, email…" value="${esc(q)}" />
    </div>
    <div class="panel"><div class="panel-body" id="client-list"></div></div>`;

  const list = $("#client-list");
  if (!clients.length) {
    list.innerHTML = empty("👤", q ? "No clients match your search." : "No clients yet. Add your first client.");
  } else {
    list.innerHTML = `<table><thead><tr>
      <th>Name</th><th>Company</th><th>Email</th><th>Phone</th><th class="num">Matters</th>
    </tr></thead><tbody>${clients
      .map(
        (c) => `<tr class="clickable" data-id="${c.id}">
          <td><span class="link">${esc(c.name)}</span></td>
          <td>${esc(c.company) || '<span class="muted">—</span>'}</td>
          <td>${esc(c.email) || '<span class="muted">—</span>'}</td>
          <td>${esc(c.phone) || '<span class="muted">—</span>'}</td>
          <td class="num mono">${c.matter_count}</td></tr>`
      )
      .join("")}</tbody></table>`;
    list.querySelectorAll("tr[data-id]").forEach((r) => (r.onclick = () => (location.hash = "#/clients/" + r.dataset.id)));
  }

  const search = $("#client-search");
  search.oninput = debounce(() => { clientSearch.value = search.value; renderClients().then(() => $("#client-search").focus()); }, 250);
  $("#new-client").onclick = () => clientForm();
}
const clientSearch = { value: "" };

function clientForm(existing) {
  const c = existing || {};
  const body = `<form id="client-form">
    ${field("Full name", "name", { value: c.name, required: true })}
    ${field("Company / Organization", "company", { value: c.company })}
    <div class="field-row">${field("Email", "email", { type: "email", value: c.email })}${field("Phone", "phone", { value: c.phone })}</div>
    ${field("Address", "address", { value: c.address })}
    ${textarea("Notes", "notes", c.notes)}
  </form>`;
  const foot = `<button class="btn secondary" data-close>Cancel</button><button class="btn" id="save-client">Save</button>`;
  openModal(existing ? "Edit Client" : "New Client", body, foot);
  $("#save-client").onclick = async () => {
    const data = formData($("#client-form"));
    if (!data.name.trim()) return toast("Name is required", "err");
    try {
      if (existing) await api("/clients/" + existing.id, "PUT", data);
      else await api("/clients", "POST", data);
      closeModal();
      toast("Client saved");
      route();
    } catch (e) { toast(e.message, "err"); }
  };
}

async function renderClientDetail(id) {
  let c;
  try { c = await api("/clients/" + id); } catch (e) { return notFound(e.message); }
  const matters = c.matters
    .map(
      (m) => `<tr class="clickable" data-goto="#/matters/${m.id}">
        <td><span class="link">${esc(m.title)}</span></td>
        <td>${esc(m.matter_number) || '<span class="muted">—</span>'}</td>
        <td>${esc(m.practice_area) || '<span class="muted">—</span>'}</td>
        <td>${badge(m.status)}</td></tr>`
    )
    .join("");

  view.innerHTML = `
    <a class="back-link" href="#/clients">← Clients</a>
    <div class="page-head">
      <div><h1>${esc(c.name)}</h1><p>${esc(c.company) || "Individual client"}</p></div>
      <div class="chips">
        <button class="btn secondary small" id="edit-client">Edit</button>
        <button class="btn small" id="add-matter">+ New Matter</button>
        <button class="btn danger small" id="del-client">Delete</button>
      </div>
    </div>
    <div class="panel"><div class="panel-body pad">
      <dl class="kv">
        <dt>Email</dt><dd>${esc(c.email) || '<span class="muted">—</span>'}</dd>
        <dt>Phone</dt><dd>${esc(c.phone) || '<span class="muted">—</span>'}</dd>
        <dt>Address</dt><dd>${esc(c.address) || '<span class="muted">—</span>'}</dd>
        <dt>Notes</dt><dd>${esc(c.notes) || '<span class="muted">—</span>'}</dd>
        <dt>Client since</dt><dd>${fmtDate(c.created_at)}</dd>
      </dl>
    </div></div>
    <div class="panel">
      <div class="panel-head">Matters (${c.matters.length})</div>
      <div class="panel-body">${
        c.matters.length
          ? `<table><thead><tr><th>Title</th><th>Number</th><th>Practice Area</th><th>Status</th></tr></thead><tbody>${matters}</tbody></table>`
          : empty("⚖", "No matters for this client yet.")
      }</div>
    </div>`;

  view.querySelectorAll("[data-goto]").forEach((r) => (r.onclick = () => (location.hash = r.dataset.goto)));
  $("#edit-client").onclick = () => clientForm(c);
  $("#add-matter").onclick = () => matterForm(null, c.id);
  $("#del-client").onclick = async () => {
    if (!confirm(`Delete ${c.name}? This also deletes all their matters, time entries, and documents.`)) return;
    try { await api("/clients/" + id, "DELETE"); toast("Client deleted"); location.hash = "#/clients"; }
    catch (e) { toast(e.message, "err"); }
  };
}

// --- Matters ---------------------------------------------------------------

const matterFilter = { status: "", q: "" };

async function renderMatters() {
  const params = new URLSearchParams();
  if (matterFilter.status) params.set("status", matterFilter.status);
  if (matterFilter.q) params.set("q", matterFilter.q);
  const matters = await api("/matters" + (params.toString() ? "?" + params : ""));

  view.innerHTML = `
    <div class="page-head">
      <div><h1>Matters</h1><p>${matters.length} matter${matters.length === 1 ? "" : "s"}</p></div>
      <button class="btn" id="new-matter">+ New Matter</button>
    </div>
    <div class="toolbar">
      <input class="search" id="matter-search" type="search" placeholder="Search title, number, area…" value="${esc(matterFilter.q)}" />
      <select id="matter-status">
        <option value="">All statuses</option>
        <option value="open">Open</option>
        <option value="pending">Pending</option>
        <option value="closed">Closed</option>
      </select>
    </div>
    <div class="panel"><div class="panel-body" id="matter-list"></div></div>`;

  $("#matter-status").value = matterFilter.status;
  const list = $("#matter-list");
  if (!matters.length) {
    list.innerHTML = empty("⚖", "No matters found.");
  } else {
    list.innerHTML = `<table><thead><tr>
      <th>Title</th><th>Client</th><th>Number</th><th>Practice Area</th><th class="num">Rate</th><th>Status</th>
    </tr></thead><tbody>${matters
      .map(
        (m) => `<tr class="clickable" data-id="${m.id}">
          <td><span class="link">${esc(m.title)}</span></td>
          <td>${esc(m.client_name || "")}</td>
          <td class="mono">${esc(m.matter_number) || '<span class="muted">—</span>'}</td>
          <td>${esc(m.practice_area) || '<span class="muted">—</span>'}</td>
          <td class="num mono">${m.billing_rate ? money(m.billing_rate) + "/h" : '<span class="muted">—</span>'}</td>
          <td>${badge(m.status)}</td></tr>`
      )
      .join("")}</tbody></table>`;
    list.querySelectorAll("tr[data-id]").forEach((r) => (r.onclick = () => (location.hash = "#/matters/" + r.dataset.id)));
  }

  const search = $("#matter-search");
  search.oninput = debounce(() => { matterFilter.q = search.value; renderMatters().then(() => $("#matter-search").focus()); }, 250);
  $("#matter-status").onchange = (e) => { matterFilter.status = e.target.value; renderMatters(); };
  $("#new-matter").onclick = () => matterForm();
}

async function matterForm(existing, presetClient) {
  const clients = await api("/clients");
  if (!clients.length && !existing) {
    return toast("Add a client first before creating a matter", "err");
  }
  const m = existing || {};
  const clientOpts = clients.map((c) => ({ value: c.id, label: c.name + (c.company ? " — " + c.company : "") }));
  const body = `<form id="matter-form">
    ${select("Client", "client_id", clientOpts, existing ? m.client_id : presetClient || "")}
    ${field("Matter title", "title", { value: m.title, required: true })}
    <div class="field-row">
      ${field("Matter number", "matter_number", { value: m.matter_number, placeholder: "e.g. 2026-0042" })}
      ${field("Practice area", "practice_area", { value: m.practice_area, placeholder: "e.g. Real Estate" })}
    </div>
    <div class="field-row">
      ${select("Status", "status", ["open", "pending", "closed"], m.status || "open")}
      ${field("Billing rate ($/hr)", "billing_rate", { type: "number", value: m.billing_rate })}
    </div>
    ${field("Opened date", "opened_date", { type: "date", value: m.opened_date || todayStr() })}
    ${textarea("Description", "description", m.description)}
  </form>`;
  const foot = `<button class="btn secondary" data-close>Cancel</button><button class="btn" id="save-matter">Save</button>`;
  openModal(existing ? "Edit Matter" : "New Matter", body, foot);
  if (existing) $("#f_client_id").disabled = true; // don't reparent an existing matter
  $("#save-matter").onclick = async () => {
    const data = formData($("#matter-form"));
    if (existing) data.client_id = existing.client_id;
    if (!data.title.trim()) return toast("Title is required", "err");
    if (!data.client_id) return toast("Select a client", "err");
    try {
      let saved;
      if (existing) saved = await api("/matters/" + existing.id, "PUT", data);
      else saved = await api("/matters", "POST", data);
      closeModal();
      toast("Matter saved");
      if (!existing) location.hash = "#/matters/" + saved.id;
      else route();
    } catch (e) { toast(e.message, "err"); }
  };
}

async function renderMatterDetail(id) {
  let m;
  try { m = await api("/matters/" + id); } catch (e) { return notFound(e.message); }

  const timeRows = m.time_entries.length
    ? m.time_entries
        .map(
          (t) => `<tr>
            <td>${fmtDate(t.entry_date)}</td>
            <td>${esc(t.description) || '<span class="muted">—</span>'}</td>
            <td>${t.billable ? '<span class="badge yes">Billable</span>' : '<span class="badge no">Non-bill</span>'}</td>
            <td class="num mono">${hrs(t.hours)}</td>
            <td class="num mono">${money(t.rate)}</td>
            <td class="num mono">${t.billable ? money(t.hours * t.rate) : "—"}</td>
            <td>${t.invoice_id ? '<span class="badge paid">Invoiced</span>' : `<button class="btn ghost small" data-del-time="${t.id}">Delete</button>`}</td>
          </tr>`
        )
        .join("")
    : `<tr><td colspan="7">${empty("⏱", "No time logged on this matter.")}</td></tr>`;

  const docRows = m.documents.length
    ? m.documents
        .map(
          (d) => `<tr>
            <td><span class="link" data-doc="${d.id}">${esc(d.title)}</span></td>
            <td>${esc(d.doc_type) || '<span class="muted">—</span>'}</td>
            <td>${fmtDate(d.created_at)}</td>
            <td><button class="btn ghost small" data-del-doc="${d.id}">Delete</button></td>
          </tr>`
        )
        .join("")
    : `<tr><td colspan="4">${empty("📄", "No documents on this matter.")}</td></tr>`;

  view.innerHTML = `
    <a class="back-link" href="#/matters">← Matters</a>
    <div class="page-head">
      <div>
        <h1>${esc(m.title)}</h1>
        <p><a class="link" href="#/clients/${m.client_id}">${esc(m.client_name)}</a>${m.client_company ? " · " + esc(m.client_company) : ""} · ${badge(m.status)}</p>
      </div>
      <div class="chips">
        <button class="btn secondary small" id="edit-matter">Edit</button>
        <button class="btn small" id="log-time">+ Log Time</button>
        <button class="btn small" id="add-doc">+ Document</button>
        <button class="btn danger small" id="del-matter">Delete</button>
      </div>
    </div>

    <div class="stat-grid">
      <div class="stat"><div class="label">Total Hours</div><div class="value accent">${hrs(m.total_hours)}</div></div>
      <div class="stat"><div class="label">Billable Value</div><div class="value money">${money(m.billable_amount)}</div></div>
      <div class="stat"><div class="label">Unbilled</div><div class="value red">${money(m.unbilled_amount)}</div></div>
      <div class="stat"><div class="label">Rate</div><div class="value">${m.billing_rate ? money(m.billing_rate) + "/h" : "—"}</div></div>
    </div>

    <div class="panel"><div class="panel-body pad">
      <dl class="kv">
        <dt>Matter number</dt><dd class="mono">${esc(m.matter_number) || '<span class="muted">—</span>'}</dd>
        <dt>Practice area</dt><dd>${esc(m.practice_area) || '<span class="muted">—</span>'}</dd>
        <dt>Opened</dt><dd>${fmtDate(m.opened_date)}</dd>
        <dt>Closed</dt><dd>${m.closed_date ? fmtDate(m.closed_date) : '<span class="muted">—</span>'}</dd>
        <dt>Description</dt><dd>${esc(m.description) || '<span class="muted">—</span>'}</dd>
      </dl>
    </div></div>

    <div class="panel">
      <div class="panel-head">
        <span>Time Entries (${m.time_entries.length})</span>
        ${m.unbilled_amount > 0 ? `<button class="btn small" id="gen-invoice">Generate Invoice · ${money(m.unbilled_amount)}</button>` : ""}
      </div>
      <div class="panel-body"><table><thead><tr>
        <th>Date</th><th>Description</th><th>Type</th><th class="num">Hours</th><th class="num">Rate</th><th class="num">Amount</th><th></th>
      </tr></thead><tbody>${timeRows}</tbody></table></div>
    </div>

    <div class="panel">
      <div class="panel-head">Documents (${m.documents.length})</div>
      <div class="panel-body"><table><thead><tr>
        <th>Title</th><th>Type</th><th>Added</th><th></th>
      </tr></thead><tbody>${docRows}</tbody></table></div>
    </div>`;

  $("#edit-matter").onclick = () => matterForm(m);
  $("#log-time").onclick = () => timeForm(m);
  $("#add-doc").onclick = () => documentForm(m);
  $("#del-matter").onclick = async () => {
    if (!confirm(`Delete matter "${m.title}" and all its time entries and documents?`)) return;
    try { await api("/matters/" + id, "DELETE"); toast("Matter deleted"); location.hash = "#/matters"; }
    catch (e) { toast(e.message, "err"); }
  };
  const gen = $("#gen-invoice");
  if (gen) gen.onclick = async () => {
    if (!confirm(`Generate an invoice for ${money(m.unbilled_amount)} of unbilled time?`)) return;
    try { const inv = await api("/invoices", "POST", { matter_id: m.id }); toast("Invoice " + inv.invoice_number + " created"); location.hash = "#/invoices/" + inv.id; }
    catch (e) { toast(e.message, "err"); }
  };
  view.querySelectorAll("[data-del-time]").forEach((b) => (b.onclick = async () => {
    if (!confirm("Delete this time entry?")) return;
    try { await api("/time_entries/" + b.dataset.delTime, "DELETE"); toast("Entry deleted"); route(); }
    catch (e) { toast(e.message, "err"); }
  }));
  view.querySelectorAll("[data-del-doc]").forEach((b) => (b.onclick = async () => {
    if (!confirm("Delete this document?")) return;
    try { await api("/documents/" + b.dataset.delDoc, "DELETE"); toast("Document deleted"); route(); }
    catch (e) { toast(e.message, "err"); }
  }));
  view.querySelectorAll("[data-doc]").forEach((el) => (el.onclick = () => showDocument(m.documents.find((d) => String(d.id) === el.dataset.doc))));
}

// --- Time tracking ---------------------------------------------------------

function timeForm(matter) {
  const body = `<form id="time-form">
    <div class="field-row">
      ${field("Date", "entry_date", { type: "date", value: todayStr() })}
      ${field("Hours", "hours", { type: "number", placeholder: "e.g. 1.5" })}
    </div>
    ${textarea("Description of work", "description", "", "Drafted motion, client call, research…")}
    <div class="field-row">
      ${field("Rate ($/hr)", "rate", { type: "number", value: matter.billing_rate })}
      <div class="field"><label>&nbsp;</label><label class="check-inline"><input type="checkbox" name="billable" checked /> Billable</label></div>
    </div>
  </form>`;
  const foot = `<button class="btn secondary" data-close>Cancel</button><button class="btn" id="save-time">Log Time</button>`;
  openModal(`Log Time — ${matter.title}`, body, foot);
  $("#save-time").onclick = async () => {
    const data = formData($("#time-form"));
    data.matter_id = matter.id;
    if (!(Number(data.hours) > 0)) return toast("Enter hours greater than 0", "err");
    try { await api("/time_entries", "POST", data); closeModal(); toast("Time logged"); route(); }
    catch (e) { toast(e.message, "err"); }
  };
}

async function renderTime() {
  const entries = await api("/time_entries");
  const totalHours = entries.reduce((a, e) => a + e.hours, 0);
  const totalValue = entries.reduce((a, e) => a + (e.billable ? e.hours * e.rate : 0), 0);
  const unbilled = entries.reduce((a, e) => a + (e.billable && !e.invoice_id ? e.hours * e.rate : 0), 0);

  view.innerHTML = `
    <div class="page-head"><div><h1>Time Tracking</h1><p>All logged time across matters</p></div></div>
    <div class="stat-grid">
      <div class="stat"><div class="label">Entries</div><div class="value">${entries.length}</div></div>
      <div class="stat"><div class="label">Total Hours</div><div class="value accent">${hrs(totalHours)}</div></div>
      <div class="stat"><div class="label">Billable Value</div><div class="value money">${money(totalValue)}</div></div>
      <div class="stat"><div class="label">Unbilled</div><div class="value red">${money(unbilled)}</div></div>
    </div>
    <div class="panel"><div class="panel-body" id="time-list"></div></div>`;

  const list = $("#time-list");
  if (!entries.length) {
    list.innerHTML = empty("⏱", "No time entries yet. Open a matter to log time.");
    return;
  }
  list.innerHTML = `<table><thead><tr>
    <th>Date</th><th>Matter</th><th>Client</th><th>Description</th><th>Type</th>
    <th class="num">Hours</th><th class="num">Amount</th><th>Billing</th>
  </tr></thead><tbody>${entries
    .map(
      (t) => `<tr class="clickable" data-goto="#/matters/${t.matter_id}">
        <td>${fmtDate(t.entry_date)}</td>
        <td><span class="link">${esc(t.matter_title)}</span></td>
        <td>${esc(t.client_name)}</td>
        <td>${esc(t.description) || '<span class="muted">—</span>'}</td>
        <td>${t.billable ? '<span class="badge yes">Billable</span>' : '<span class="badge no">Non-bill</span>'}</td>
        <td class="num mono">${hrs(t.hours)}</td>
        <td class="num mono">${t.billable ? money(t.hours * t.rate) : "—"}</td>
        <td>${t.invoice_id ? '<span class="badge paid">Invoiced</span>' : '<span class="badge unpaid">Unbilled</span>'}</td></tr>`
    )
    .join("")}</tbody></table>`;
  list.querySelectorAll("[data-goto]").forEach((r) => (r.onclick = () => (location.hash = r.dataset.goto)));
}

// --- Documents -------------------------------------------------------------

async function documentForm(matter) {
  // matter may be null (from global documents view) -> pick a matter
  let matterOpts = [];
  let preselect = matter ? matter.id : "";
  if (!matter) {
    const matters = await api("/matters");
    matterOpts = [{ value: "", label: "— None (general) —" }].concat(
      matters.map((m) => ({ value: m.id, label: m.title + " (" + m.client_name + ")" }))
    );
  }
  const matterField = matter
    ? ""
    : select("Attach to matter", "matter_id", matterOpts, preselect);
  const body = `<form id="doc-form">
    ${field("Document title", "title", { required: true, placeholder: "e.g. Retainer Agreement" })}
    ${matterField}
    <div class="field-row">
      ${field("Type", "doc_type", { placeholder: "Contract, Pleading, Letter…" })}
      ${field("Filename / reference", "filename", { placeholder: "retainer.pdf" })}
    </div>
    ${textarea("Content / notes", "content", "", "Paste text, a summary, or a link/location reference.")}
  </form>`;
  const foot = `<button class="btn secondary" data-close>Cancel</button><button class="btn" id="save-doc">Save</button>`;
  openModal(matter ? `Add Document — ${matter.title}` : "New Document", body, foot);
  $("#save-doc").onclick = async () => {
    const data = formData($("#doc-form"));
    if (matter) data.matter_id = matter.id;
    if (!data.title.trim()) return toast("Title is required", "err");
    try { await api("/documents", "POST", data); closeModal(); toast("Document saved"); route(); }
    catch (e) { toast(e.message, "err"); }
  };
}

function showDocument(d) {
  if (!d) return;
  const body = `<dl class="kv">
    <dt>Type</dt><dd>${esc(d.doc_type) || '<span class="muted">—</span>'}</dd>
    <dt>Filename</dt><dd class="mono">${esc(d.filename) || '<span class="muted">—</span>'}</dd>
    <dt>Added</dt><dd>${fmtDate(d.created_at)}</dd>
  </dl>
  <div class="field" style="margin-top:14px;"><label>Content / notes</label>
    <div class="panel" style="margin:0;"><div class="panel-body pad" style="white-space:pre-wrap;">${esc(d.content) || '<span class="muted">No content.</span>'}</div></div>
  </div>`;
  openModal(d.title, body, `<button class="btn secondary" data-close>Close</button>`, true);
}

async function renderDocuments() {
  const docs = await api("/documents");
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Documents</h1><p>${docs.length} document${docs.length === 1 ? "" : "s"}</p></div>
      <button class="btn" id="new-doc">+ New Document</button>
    </div>
    <div class="panel"><div class="panel-body" id="doc-list"></div></div>`;
  $("#new-doc").onclick = () => documentForm(null);
  const list = $("#doc-list");
  if (!docs.length) { list.innerHTML = empty("📄", "No documents yet."); return; }
  list.innerHTML = `<table><thead><tr>
    <th>Title</th><th>Type</th><th>Matter</th><th>Client</th><th>Added</th><th></th>
  </tr></thead><tbody>${docs
    .map(
      (d) => `<tr>
        <td><span class="link" data-doc="${d.id}">${esc(d.title)}</span></td>
        <td>${esc(d.doc_type) || '<span class="muted">—</span>'}</td>
        <td>${d.matter_id ? `<span class="link" data-goto="#/matters/${d.matter_id}">${esc(d.matter_title)}</span>` : '<span class="muted">—</span>'}</td>
        <td>${esc(d.client_name) || '<span class="muted">—</span>'}</td>
        <td>${fmtDate(d.created_at)}</td>
        <td><button class="btn ghost small" data-del="${d.id}">Delete</button></td></tr>`
    )
    .join("")}</tbody></table>`;
  list.querySelectorAll("[data-doc]").forEach((el) => (el.onclick = () => showDocument(docs.find((d) => String(d.id) === el.dataset.doc))));
  list.querySelectorAll("[data-goto]").forEach((el) => (el.onclick = (e) => { e.stopPropagation(); location.hash = el.dataset.goto; }));
  list.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
    if (!confirm("Delete this document?")) return;
    try { await api("/documents/" + b.dataset.del, "DELETE"); toast("Document deleted"); route(); }
    catch (e) { toast(e.message, "err"); }
  }));
}

// --- Invoices / Billing ----------------------------------------------------

const invoiceFilter = { status: "" };

async function renderInvoices() {
  const invoices = await api("/invoices" + (invoiceFilter.status ? "?status=" + invoiceFilter.status : ""));
  const outstanding = invoices.filter((i) => i.status === "unpaid").reduce((a, i) => a + i.total, 0);
  const collected = invoices.filter((i) => i.status === "paid").reduce((a, i) => a + i.total, 0);

  view.innerHTML = `
    <div class="page-head"><div><h1>Billing</h1><p>Invoices generated from billable time</p></div></div>
    <div class="stat-grid">
      <div class="stat"><div class="label">Invoices</div><div class="value">${invoices.length}</div></div>
      <div class="stat"><div class="label">Outstanding</div><div class="value red">${money(outstanding)}</div></div>
      <div class="stat"><div class="label">Collected</div><div class="value green">${money(collected)}</div></div>
    </div>
    <div class="toolbar">
      <select id="inv-status">
        <option value="">All invoices</option>
        <option value="unpaid">Unpaid</option>
        <option value="paid">Paid</option>
        <option value="void">Void</option>
      </select>
      <div class="spacer"></div>
      <span class="muted">Generate invoices from a matter's time entries.</span>
    </div>
    <div class="panel"><div class="panel-body" id="inv-list"></div></div>`;
  $("#inv-status").value = invoiceFilter.status;
  $("#inv-status").onchange = (e) => { invoiceFilter.status = e.target.value; renderInvoices(); };

  const list = $("#inv-list");
  if (!invoices.length) { list.innerHTML = empty("🧾", "No invoices yet. Open a matter with unbilled time to generate one."); return; }
  list.innerHTML = `<table><thead><tr>
    <th>Invoice #</th><th>Client</th><th>Matter</th><th>Issued</th><th class="num">Total</th><th>Status</th>
  </tr></thead><tbody>${invoices
    .map(
      (i) => `<tr class="clickable" data-id="${i.id}">
        <td class="mono"><span class="link">${esc(i.invoice_number)}</span></td>
        <td>${esc(i.client_name)}</td>
        <td>${esc(i.matter_title) || '<span class="muted">—</span>'}</td>
        <td>${fmtDate(i.issue_date)}</td>
        <td class="num mono">${money(i.total)}</td>
        <td>${badge(i.status)}</td></tr>`
    )
    .join("")}</tbody></table>`;
  list.querySelectorAll("tr[data-id]").forEach((r) => (r.onclick = () => (location.hash = "#/invoices/" + r.dataset.id)));
}

async function renderInvoiceDetail(id) {
  let inv;
  try { inv = await api("/invoices/" + id); } catch (e) { return notFound(e.message); }
  const lines = inv.line_items
    .map(
      (t) => `<tr>
        <td>${fmtDate(t.entry_date)}</td>
        <td>${esc(t.description) || '<span class="muted">—</span>'}</td>
        <td class="num mono">${hrs(t.hours)}</td>
        <td class="num mono">${money(t.rate)}</td>
        <td class="num mono">${money(t.hours * t.rate)}</td></tr>`
    )
    .join("");

  view.innerHTML = `
    <a class="back-link" href="#/invoices">← Billing</a>
    <div class="page-head">
      <div><h1>${esc(inv.invoice_number)}</h1><p>${badge(inv.status)} · Issued ${fmtDate(inv.issue_date)}</p></div>
      <div class="chips">
        ${inv.status === "unpaid" ? `<button class="btn small" id="mark-paid">Mark Paid</button>` : ""}
        ${inv.status !== "void" ? `<button class="btn secondary small" id="mark-void">Void</button>` : ""}
        <button class="btn danger small" id="del-invoice">Delete</button>
      </div>
    </div>
    <div class="panel"><div class="panel-body pad invoice-doc">
      <div class="inv-head">
        <div>
          <h3>Bill To</h3>
          <div><strong>${esc(inv.client_name)}</strong></div>
          ${inv.client_company ? `<div>${esc(inv.client_company)}</div>` : ""}
          ${inv.client_address ? `<div class="muted">${esc(inv.client_address)}</div>` : ""}
          ${inv.client_email ? `<div class="muted">${esc(inv.client_email)}</div>` : ""}
        </div>
        <div style="text-align:right;">
          <h3>${esc(inv.invoice_number)}</h3>
          <div>Issued: ${fmtDate(inv.issue_date)}</div>
          ${inv.due_date ? `<div>Due: ${fmtDate(inv.due_date)}</div>` : ""}
          <div>Matter: ${esc(inv.matter_title) || "—"}</div>
        </div>
      </div>
      <table><thead><tr><th>Date</th><th>Description</th><th class="num">Hours</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead>
      <tbody>${lines}</tbody>
      <tfoot><tr class="inv-total-row"><td colspan="4" class="num">Total</td><td class="num mono">${money(inv.total)}</td></tr></tfoot>
      </table>
      ${inv.notes ? `<p class="muted" style="margin-top:16px;">${esc(inv.notes)}</p>` : ""}
    </div></div>`;

  const paid = $("#mark-paid");
  if (paid) paid.onclick = async () => { try { await api("/invoices/" + id, "PUT", { status: "paid" }); toast("Marked paid"); route(); } catch (e) { toast(e.message, "err"); } };
  const voidBtn = $("#mark-void");
  if (voidBtn) voidBtn.onclick = async () => { if (!confirm("Void this invoice?")) return; try { await api("/invoices/" + id, "PUT", { status: "void" }); toast("Invoice voided"); route(); } catch (e) { toast(e.message, "err"); } };
  $("#del-invoice").onclick = async () => {
    if (!confirm("Delete this invoice? Its time entries return to unbilled.")) return;
    try { await api("/invoices/" + id, "DELETE"); toast("Invoice deleted"); location.hash = "#/invoices"; }
    catch (e) { toast(e.message, "err"); }
  };
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

function notFound(msg) {
  view.innerHTML = `<div class="page-head"><h1>Not found</h1></div>${empty("🔍", msg || "That record does not exist.")}`;
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

// ---------------------------------------------------------------------------
// Authentication UI
// ---------------------------------------------------------------------------

const authScreen = $("#auth-screen");
const appEl = $("#app");

function showAuth(html) {
  appEl.classList.add("hidden");
  authScreen.classList.remove("hidden");
  authScreen.innerHTML = `<div class="auth-card">
    <div class="auth-brand"><div class="brand-mark">§</div>
      <div><div class="t1">Practice Management</div><div class="t2">Law Firm</div></div></div>
    ${html}
  </div>`;
}

function showApp() {
  authScreen.classList.add("hidden");
  authScreen.innerHTML = "";
  appEl.classList.remove("hidden");
  renderUserBox();
  if (!location.hash) location.hash = "#/dashboard";
  route();
}

function renderUserBox() {
  const u = currentUser || {};
  const initials = (u.name || u.username || "?").trim().slice(0, 1).toUpperCase();
  $("#nav-users").style.display = u.role === "admin" ? "" : "none";
  $("#user-box").innerHTML = `
    <div class="who">
      <div class="avatar">${esc(initials)}</div>
      <div><div class="uname">${esc(u.name || u.username)}</div><div class="urole">${esc(u.role)}</div></div>
    </div>
    <div class="actions">
      <a id="change-pw">Password</a>
      <a id="logout">Log out</a>
    </div>`;
  $("#logout").onclick = logout;
  $("#change-pw").onclick = changePasswordForm;
}

function renderSetup() {
  showAuth(`
    <h2>Create administrator</h2>
    <p class="sub">Welcome. Set up the first account — it will have full administrator access.</p>
    <div id="auth-err"></div>
    <form id="setup-form">
      ${field("Your name", "name", { placeholder: "Jane Attorney" })}
      ${field("Username", "username", { placeholder: "jane", required: true })}
      ${field("Password", "password", { type: "password", placeholder: "At least 6 characters", required: true })}
      ${field("Confirm password", "confirm", { type: "password", required: true })}
      <button class="btn" id="setup-btn" type="submit">Create account &amp; sign in</button>
    </form>`);
  $("#setup-form").onsubmit = async (e) => {
    e.preventDefault();
    const d = formData($("#setup-form"));
    if ((d.password || "").length < 6) return authError("Password must be at least 6 characters.");
    if (d.password !== d.confirm) return authError("Passwords do not match.");
    try {
      const res = await api("/auth/setup", "POST", { name: d.name, username: d.username, password: d.password });
      currentUser = res.user;
      toast("Welcome, " + (currentUser.name || currentUser.username));
      showApp();
    } catch (err) { authError(err.message); }
  };
}

function renderLogin(message) {
  showAuth(`
    <h2>Sign in</h2>
    <p class="sub">Enter your credentials to access the system.</p>
    <div id="auth-err"></div>
    <form id="login-form">
      ${field("Username", "username", { required: true })}
      ${field("Password", "password", { type: "password", required: true })}
      <button class="btn" id="login-btn" type="submit">Sign in</button>
    </form>`);
  if (message) authError(message);
  $("#f_username").focus();
  $("#login-form").onsubmit = async (e) => {
    e.preventDefault();
    const d = formData($("#login-form"));
    try {
      const res = await api("/auth/login", "POST", { username: d.username, password: d.password });
      currentUser = res.user;
      toast("Signed in");
      showApp();
    } catch (err) { authError(err.message); }
  };
}

function authError(msg) {
  const box = $("#auth-err");
  if (box) box.innerHTML = `<div class="auth-error">${esc(msg)}</div>`;
}

async function logout() {
  try { await api("/auth/logout", "POST"); } catch (_) { /* ignore */ }
  currentUser = null;
  renderLogin();
}

function changePasswordForm() {
  const body = `<form id="pw-form">
    ${field("Current password", "current_password", { type: "password", required: true })}
    ${field("New password", "new_password", { type: "password", placeholder: "At least 6 characters", required: true })}
    ${field("Confirm new password", "confirm", { type: "password", required: true })}
  </form>`;
  openModal("Change Password", body, `<button class="btn secondary" data-close>Cancel</button><button class="btn" id="save-pw">Update</button>`);
  $("#save-pw").onclick = async () => {
    const d = formData($("#pw-form"));
    if ((d.new_password || "").length < 6) return toast("New password must be at least 6 characters", "err");
    if (d.new_password !== d.confirm) return toast("New passwords do not match", "err");
    try {
      await api("/auth/password", "PUT", { current_password: d.current_password, new_password: d.new_password });
      closeModal(); toast("Password updated");
    } catch (e) { toast(e.message, "err"); }
  };
}

// ---------------------------------------------------------------------------
// Users view (admin only)
// ---------------------------------------------------------------------------

async function renderUsers() {
  if (!currentUser || currentUser.role !== "admin") {
    return notFound("Administrator access required.");
  }
  const users = await api("/users");
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Users</h1><p>Manage who can access the system</p></div>
      <button class="btn" id="new-user">+ New User</button>
    </div>
    <div class="panel"><div class="panel-body"><table><thead><tr>
      <th>Username</th><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last login</th><th></th>
    </tr></thead><tbody>${users
      .map(
        (u) => `<tr>
          <td class="mono">${esc(u.username)}${u.id === currentUser.id ? ' <span class="muted">(you)</span>' : ""}</td>
          <td>${esc(u.name) || '<span class="muted">—</span>'}</td>
          <td>${esc(u.email) || '<span class="muted">—</span>'}</td>
          <td><span class="badge ${u.role === "admin" ? "pending" : "no"}">${esc(u.role)}</span></td>
          <td>${u.active ? '<span class="badge yes">Active</span>' : '<span class="badge void">Disabled</span>'}</td>
          <td>${u.last_login ? fmtDate(u.last_login) : '<span class="muted">never</span>'}</td>
          <td>
            <button class="btn ghost small" data-edit="${u.id}">Edit</button>
            ${u.id === currentUser.id ? "" : `<button class="btn ghost small" data-del="${u.id}">Delete</button>`}
          </td></tr>`
      )
      .join("")}</tbody></table></div></div>`;

  $("#new-user").onclick = () => userForm();
  view.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => userForm(users.find((u) => String(u.id) === b.dataset.edit))));
  view.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
    const u = users.find((x) => String(x.id) === b.dataset.del);
    if (!confirm(`Delete user "${u.username}"? This cannot be undone.`)) return;
    try { await api("/users/" + b.dataset.del, "DELETE"); toast("User deleted"); route(); }
    catch (e) { toast(e.message, "err"); }
  }));
}

function userForm(existing) {
  const u = existing || {};
  const body = `<form id="user-form">
    ${field("Username", "username", { value: u.username, required: !existing })}
    ${existing ? "" : '<div class="field" style="margin-top:-8px;"><span class="muted" style="font-size:12px;">Lowercase letters, numbers, . _ - (3–32 chars)</span></div>'}
    ${field("Full name", "name", { value: u.name })}
    ${field("Email", "email", { type: "email", value: u.email })}
    <div class="field-row">
      ${select("Role", "role", [{ value: "member", label: "Member" }, { value: "admin", label: "Administrator" }], u.role || "member")}
      ${existing ? select("Status", "active", [{ value: "1", label: "Active" }, { value: "0", label: "Disabled" }], u.active ? "1" : "0") : ""}
    </div>
    ${field(existing ? "Reset password (optional)" : "Password", "password", { type: "password", placeholder: existing ? "Leave blank to keep current" : "At least 6 characters", required: !existing })}
  </form>`;
  openModal(existing ? "Edit User" : "New User", body, `<button class="btn secondary" data-close>Cancel</button><button class="btn" id="save-user">Save</button>`);
  if (existing) $("#f_username").disabled = true; // usernames are immutable
  $("#save-user").onclick = async () => {
    const d = formData($("#user-form"));
    if (d.active !== undefined) d.active = d.active === "1";
    if (!existing && !d.username.trim()) return toast("Username is required", "err");
    if (!existing && (d.password || "").length < 6) return toast("Password must be at least 6 characters", "err");
    if (existing && !d.password) delete d.password; // don't send an empty password
    try {
      if (existing) await api("/users/" + existing.id, "PUT", d);
      else await api("/users", "POST", d);
      closeModal(); toast("User saved"); route();
    } catch (e) { toast(e.message, "err"); }
  };
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

async function route() {
  if (!currentUser) return; // guarded views require a session
  const hash = location.hash || "#/dashboard";
  const parts = hash.replace(/^#\//, "").split("/");
  const [section, id] = parts;

  // highlight nav
  document.querySelectorAll(".nav-link").forEach((a) => {
    a.classList.toggle("active", a.dataset.view === section);
  });

  try {
    if (section === "dashboard" || section === "") await renderDashboard();
    else if (section === "clients" && id) await renderClientDetail(id);
    else if (section === "clients") await renderClients();
    else if (section === "matters" && id) await renderMatterDetail(id);
    else if (section === "matters") await renderMatters();
    else if (section === "time") await renderTime();
    else if (section === "documents") await renderDocuments();
    else if (section === "invoices" && id) await renderInvoiceDetail(id);
    else if (section === "invoices") await renderInvoices();
    else if (section === "users") await renderUsers();
    else notFound("Unknown page.");
  } catch (e) {
    if (e.message === "Not authenticated") return; // handled by api()
    view.innerHTML = `<div class="page-head"><h1>Error</h1></div>${empty("⚠", e.message)}`;
  }
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

async function bootstrap() {
  try {
    const status = await api("/auth/status");
    if (status.setup_needed) return renderSetup();
    if (status.user) { currentUser = status.user; return showApp(); }
    return renderLogin();
  } catch (e) {
    showAuth(`<h2>Unavailable</h2><p class="sub">Could not reach the server. Is it running?</p>
      <div class="auth-error">${esc(e.message)}</div>`);
  }
}

window.addEventListener("hashchange", route);
window.addEventListener("DOMContentLoaded", bootstrap);
