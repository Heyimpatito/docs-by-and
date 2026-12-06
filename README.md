# docs by and

Editor personal de documentos, escáner y cartera. PWA móvil primero.
Todo el procesamiento (pdf.js, pdf-lib, escáner) ocurre en el navegador; los documentos se guardan en IndexedDB del dispositivo.

## Acceso por invitación
No hay registro. El middleware (`middleware.js`) solo deja pasar a quien tiene una sesión firmada, que se obtiene en `/acceso` con un código.

Variables de entorno en Vercel:
- `ACCESS_CODES`: lista `Nombre:código`, separada por comas. Ej.: `Andrés:tinta-sello-42, Laura:papel-azul-17`. Quitar o cambiar un código revoca el acceso de esa persona.
- `SESSION_SECRET`: cadena aleatoria de 32+ caracteres. Cambiarla cierra la sesión de todo el mundo.

## Desarrollo
```
npm install
npm run dev      # sin puerta de acceso (el middleware solo corre en Vercel)
npm run build
```
