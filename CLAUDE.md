# PULSO: frontend

Web de PULSO, app de gimnasio (proyecto de clase): reservar clases, apuntar rutinas y entrenos, y recomendaciones de rutinas.
La API está en `../backend`.

## Cómo trabajar en este proyecto

- Responde en español. Los textos de la web y los comentarios del código también van en español.
- Pregunta antes de hacer commit o push.
- `npm start` sirve en http://localhost:4300 y reenvía `/api` al 8090. No uses 4200/8080, que son de otro proyecto.

## Stack

Angular 22 **zoneless** con componentes standalone y signals. Tras cambios asíncronos se llama a `refreshView(cdr)`.
Los paneles usan las clases de `shared/panel/panel-ui.css` (`.pui`, `card`, `chip`, `btn`…).

## Mapa

- `core/services/gym-api.ts` (`GymApi`): tipos y llamadas a la API. `core/config/gym-info.ts`: datos del gimnasio.
- `pages/entrenar`: rutinas, recomendaciones, historial y perfil (pestañas); `routine-editor.ts` lo reutiliza el admin.
- `pages/entreno`: registro de un entreno en curso (`/entrenar/entreno/:id`), guardado en localStorage.
- `pages/reservar`: reservar sesión (ruta `/reservar`) y apuntarse a la lista de espera de las completas (el aviso sale en la propia fila).
- `pages/panel-admin/admin-grupos`: grupos de entreno (tarjetas, crear, ampliar, socio fijo o una sola sesión, terminar). Con signals.
- `pages/panel-admin/admin-recomendador` (pestaña «Rutinas»): métricas, plantillas del gimnasio, parámetros y «¿Qué vería este socio?».
