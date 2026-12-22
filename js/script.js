"use strict";

const page = document.querySelector("[data-catalog]");
const appList = document.querySelector("[data-app-list]");

function titleFromSlug(slug) {
  return slug
    .split(/[-_]+/)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function renderApps(apps) {
  appList.replaceChildren();

  if (!apps.length) {
    const empty = document.createElement("li");
    empty.className = "status";
    empty.textContent = "Todavía no hay aplicaciones.";
    appList.append(empty);
    return;
  }

  for (const app of apps) {
    const item = document.createElement("li");
    item.className = "app-card";

    const link = document.createElement("a");
    link.href = `./${encodeURIComponent(app.slug)}/`;
    link.textContent = titleFromSlug(app.slug);

    item.append(link);
    appList.append(item);
  }
}

async function loadApps() {
  try {
    const response = await fetch(page.dataset.catalogUrl);
    if (!response.ok) {
      throw new Error(`No se pudo cargar el catálogo (${response.status}).`);
    }

    const catalog = await response.json();
    const apps = page.dataset.catalog === "games" ? catalog.games : catalog.apps;
    if (!Array.isArray(apps)) {
      throw new Error("El catálogo no contiene una lista de aplicaciones válida.");
    }

    renderApps(apps);
  } catch (error) {
    const message = document.createElement("li");
    message.className = "status";
    message.textContent = "No se pudo cargar el catálogo. Inténtalo de nuevo más tarde.";
    appList.replaceChildren(message);
    console.error(error);
  }
}

loadApps();
