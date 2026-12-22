# Rlogrono.github.io

Web estática con un selector de aplicaciones en la raíz y una colección de juegos en `/games/`.

## Añadir una aplicación o un juego

- Para que una carpeta aparezca en el selector principal, créala en la raíz y añade dentro un `index.html`.
- Para que aparezca en el selector de juegos, créala dentro de `games/` y añade dentro un `index.html`.
- Los nombres de carpeta deben usar minúsculas, números, guiones (`-`) o guiones bajos (`_`), sin espacios. Por ejemplo, `my-profile` se muestra como **My Profile** y `bounce_ball` como **Bounce Ball**.
- El catálogo se genera automáticamente durante el despliegue de GitHub Pages. Para actualizarlo en una vista local, ejecuta `node scripts/generate-catalog.mjs` desde la raíz.

Las páginas pueden compartir los estilos de `css/styles.css` y el comportamiento del selector de `js/script.js`.

El juego de vueltas cronometradas está en [`games/racing_v1/`](games/racing_v1/) y aparece automáticamente en el catálogo de Games porque su carpeta incluye un `index.html`.
