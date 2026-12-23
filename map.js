"use strict";
// ?home=12 opens one home. ?show=1,2 shows only those homes.

const query = new URLSearchParams(location.search);
const chosen = Number(query.get("home")) || null;
const show = query.has("show") ? new Set(query.get("show").split(",").map(Number)) : null;
const app = window.Telegram?.WebApp;
const inTelegram = Boolean(app?.initData);
const info = document.getElementById("info");
const allButton = document.getElementById("all");

const map = L.map("map").setView([57.7, 11.95], 12);
map.attributionControl.setPrefix(false);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
// Buildings too close to tell apart share a pin until you zoom in.
const pins = L.markerClusterGroup({
  maxClusterRadius: 34,
  showCoverageOnHover: false,
  iconCreateFunction: (cluster) =>
    pin(cluster.getAllChildMarkers().reduce((sum, m) => sum + m.options.homes, 0), "pin several"),
}).addTo(map);

function pin(number, className) {
  return L.divIcon({ className, html: `<span>${number}</span>`, iconSize: [32, 32], popupAnchor: [0, -14] });
}

if (inTelegram) {
  app.ready();
  app.expand();
  // Links must be opened by Telegram, or they replace the map.
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[href^='https://']");
    if (link) {
      event.preventDefault();
      app.openLink(link.href);
    }
  });
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function link(text, url) {
  const node = el("a", text);
  if (url.startsWith("https://")) node.href = url;
  node.target = "_blank";
  node.rel = "noopener";
  return node;
}

const day = (iso) => new Date(iso + "T12:00").toLocaleDateString("sv-SE", { day: "numeric", month: "long" });
const count = (n) => (n === 1 ? "1 bostad" : `${n} bostäder`);

function popup(homes) {
  const box = el("div");
  box.append(el("h2", homes[0].address));
  box.append(el("p", [homes[0].area, count(homes.length)].filter(Boolean).join(" · "), "muted"));
  if (homes[0].approximate) box.append(el("p", "Ungefärlig plats på gatan", "muted"));
  box.append(link("📍 Öppna i Google Maps", homes[0].maps));
  for (const x of homes) {
    const row = el("div", "", x.id === chosen ? "home chosen" : "home");
    const facts = [
      x.rent !== null && `${x.rent.toLocaleString("sv-SE")} kr/mån`,
      x.rooms !== null && `${x.rooms.toLocaleString("sv-SE")} rum`,
      x.size !== null && `${x.size.toLocaleString("sv-SE")} m²`,
      x.furnished !== null && (x.furnished ? "möblerad" : "omöblerad"),
    ].filter(Boolean);
    if (x.title !== x.address) row.append(el("p", x.title, "muted"));
    row.append(el("p", facts.join(" · ")));
    if (x.move_in) row.append(el("p", `Inflytt ${day(x.move_in)}`));
    if (x.apply_by) row.append(el("p", `Ansök senast ${day(x.apply_by)}`));
    row.append(link(`Öppna annonsen (${x.source})`, x.url));
    box.append(row);
  }
  return box;
}

function draw(all, filter) {
  pins.clearLayers();
  const homes = filter ? all.filter((x) => filter.has(x.id)) : all;
  const buildings = Map.groupBy
    ? Map.groupBy(homes.filter((x) => x.lat !== null), (x) => x.address)
    : homes.filter((x) => x.lat !== null).reduce(
        (m, x) => m.set(x.address, [...(m.get(x.address) || []), x]), new Map());
  const points = [];
  let open = null;
  for (const [address, group] of buildings) {
    group.sort((a, b) => (b.id === chosen) - (a.id === chosen)); // the opened home first
    const at = [group[0].lat, group[0].lon];
    const marker = L.marker(at, {
      title: `${address}: ${count(group.length)}`,
      homes: group.length,
      icon: pin(group.length, group[0].approximate ? "pin approximate" : "pin"),
    }).bindPopup(popup(group), { maxHeight: Math.min(320, innerHeight * 0.5), maxWidth: 260 }).addTo(pins);
    points.push(at);
    if (group.some((x) => x.id === chosen)) open = marker;
  }
  if (open) {
    map.setView(open.getLatLng(), 16, { animate: false });
    pins.zoomToShowLayer(open, () => open.openPopup());
  } else if (points.length) {
    map.fitBounds(points, { padding: [50, 50], maxZoom: 15 });
  }

  const missing = homes.filter((x) => x.lat === null);
  let text = homes.length ? count(homes.length) : "Inga lediga bostäder just nu.";
  if (missing.length) text += `. Saknar plats: ${missing.map((x) => x.title).join(", ")}`;
  if (chosen && !filter && !open) text = "Bostaden finns inte på kartan. Är den ny kan det ta några minuter.";
  if (filter && !homes.length) text = "Bostäderna finns inte på kartan längre.";
  info.textContent = text;
  allButton.hidden = !filter || homes.length === all.length;
}

async function load() {
  const response = await fetch("homes.json", { cache: "no-cache" });
  if (!response.ok) throw new Error(response.status);
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" }); // YYYY-MM-DD
  const all = (await response.json()).homes.filter((x) => !x.apply_by || x.apply_by >= today);
  allButton.onclick = () => draw(all, null);
  draw(all, show);
}

load().catch(() => { info.textContent = "Kunde inte hämta bostäderna. Försök igen om en stund."; });
