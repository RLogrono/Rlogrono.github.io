import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const appNamePattern = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;

function discoverApps(parentDirectory) {
  return readdirSync(parentDirectory, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !entry.name.startsWith("."))
    .filter(entry => {
      const directory = join(parentDirectory, entry.name);
      return readdirSync(directory).includes("index.html");
    })
    .map(entry => {
      if (!appNamePattern.test(entry.name)) {
        throw new Error(`Nombre de aplicación inválido: "${entry.name}". Usa minúsculas, números, "-" o "_".`);
      }
      return { slug: entry.name };
    })
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

const catalog = {
  apps: discoverApps("."),
  games: discoverApps("games")
};

writeFileSync("catalog.json", `${JSON.stringify(catalog, null, 2)}\n`);
const gameLabel = catalog.games.length === 1 ? "juego" : "juegos";
console.log(`Catálogo generado: ${catalog.apps.length} aplicaciones y ${catalog.games.length} ${gameLabel}.`);
