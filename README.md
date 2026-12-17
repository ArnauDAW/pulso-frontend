# PULSO: frontend

Web de **PULSO**, la app de un gimnasio (proyecto de clase). Incluye la portada con el catálogo
y el horario, las reservas por sesión, **Entrenar** (rutinas, registro de entrenos al estilo de las apps
de gimnasio, historial con récords y recomendaciones de rutinas explicadas), el panel del socio
(plan, reservas y valoraciones) y el panel de administración (clases, sesiones, rutinas y recomendador,
socios, apertura, finanzas con cuotas y actividad).

La API está en `../backend`. Su README explica el algoritmo y las cuentas de prueba (se entra con el correo).
La guía de uso con capturas está en `../docs/Guia-de-uso-PULSO.pdf`.

## Arrancar

```bash
npm ci
npm start        # http://localhost:4300 (reenvía /api a http://localhost:8090)
npm run build
```

## Pantallas

| Ruta | Qué hay |
|---|---|
| `/` | Portada corta: la sugerencia de entrenamiento del socio, el horario de esta semana empezando por hoy con las plazas libres de cada clase (las de hoy que ya han pasado se esconden), las clases filtrables, la app en una franja (con «Cómo instalarla») y las tarifas (`#tarifas`). La dirección, el horario y el contacto están en el pie (`#contacto`) |
| `/reservar` | Pública: dos modos, **clases del horario** y **clase particular** (`?modo=particular`: el socio elige actividad, día y una hora libre del monitor, con notas para él). Clases del horario: 14 días, filtros por formato (en grupo, grupo reducido, entrenamiento personal; `?formato=PERSONAL`), tipo, franja y «solo con plazas»; al confirmar enseña cuántas clases le quedan en su plan y la regla de cancelación; el login se pide al reservar (`?clase=ID&dia=AAAA-MM-DD`). En una sesión completa con más de 2 h de margen sale **Lista de espera**: el socio ve su puesto («En espera · nº 2») y puede salir; si alguien libera la plaza, pasa sola al primero |
| `/login`, `/registro`, `/confirmar-correo`, `/activar-cuenta` | Entrar con correo y contraseña; alta (nombre, correo, contraseña y teléfono opcional) que no abre la sesión hasta confirmar el correo con el código que llega por correo; activar una cuenta de recepción o recuperar la contraseña (`?modo=recuperar`). Si el servidor no tiene correo configurado, el código se muestra en pantalla |
| `/bienvenida` | Socio: encuesta inicial (una pregunta por pantalla) tras registrarse; enseña su tipo de cliente y las rutinas del gimnasio ya adaptadas |
| `/entrenar` | Socio (`?tab=` rutinas, recomendado, ejercicios, historial o perfil): sus rutinas y las del gimnasio, editor con la biblioteca de ejercicios, cambios sugeridos para sus rutinas (aplicar / descartar) y rutinas nuevas con motivos, volumen por semana, series por músculo, registro semanal con mapa muscular del cuerpo (delante y detrás), récords (1RM) con gráfica de progreso de cada ejercicio, repetir un entreno y perfil. El componente `shared/components/body-map` pinta el mapa (también en cada rutina, en el entreno en curso y en su resumen) con altura y peso (IMC) |
| `/entrenar/entreno/:id` | Entreno en curso (`libre` o el id de la rutina): pesos rellenados con lo de la última vez, marcar series, temporizador de descanso, añadir ejercicios y resumen con récords. Se guarda en localStorage si se recarga |
| `/panel` | Socio: próxima clase, su plan (clases que le quedan y cuota del mes), «Tu semana» (objetivo, racha, 12 semanas), reservas (cambiar de sesión, cancelar, añadir al calendario .ics; en las de su grupo de entreno, «Voy», «No voy» o «Al final voy», con aviso de las que faltan por confirmar), historial con estrellas y filtro «Por valorar». Arriba de «Mis reservas», las **listas de espera** en las que está, con su puesto y «Salir de la lista» |
| `/admin` | Admin, pensado para gente que no es técnica. Menú de 8 opciones: **Inicio** (la clase que hay ahora o la siguiente con sus plazas, lo pendiente —pasar lista, cuotas sin cobrar (abre Finanzas en Cuotas), cuentas sin activar, lista de espera, grupos sin responder (abre la lista de quién va, quién no y quién no ha respondido en la próxima sesión de cada grupo), próximo día cerrado—, las clases de hoy y los socios a los que escribir: los que dejan de venir, los que están en prueba y los nuevos; sin estadísticas, que están en Finanzas), **Calendario** (pestañas Reservas y Apertura y festivos; vistas día, semana, mes y lista; la semana es una columna por día con tarjetas que dicen hora, clase, monitor y plazas, en verde si quedan, ámbar casi llena, rojo completa y azul si falta pasar lista; al bajar, la cabecera de cada día se queda arriba), **Socios**, **Grupos** (pestañas Grupos, Horario semanal y Tipos de clase; el horario enseña qué grupo fijo entrena en cada clase), **Rutinas** (rutinas del gimnasio; «Rutinas de un socio»: ver las suyas, aplicarle o descartar los cambios que le tocan según sus entrenos y ponerle una rutina que le encaje, ya adaptada; métricas; y los parámetros del recomendador plegados en «Ajustes avanzados»), **Finanzas** (cuatro cifras: ingresos, gastos, beneficio y lo que queda por cobrar este mes; el objetivo de ingresos se fija con su botón; gráficas con los colores de PULSO), **Historial** y **Mi cuenta**. El menú se puede plegar a solo iconos y se recuerda. Búsqueda rápida de socios y secciones (también con Ctrl + K). `?s=` resumen, reservas, apertura, socios, grupos, sesiones, clases, recomendador, finanzas, actividad o cuenta |

## App instalable (PWA)

En producción la web se instala en el móvil como una app (manifiesto, iconos en `public/icons` y service worker de Angular, `ngsw-config.json`). En el móvil sale «Instala la app de PULSO» (botón en Android; en iPhone, «Ver cómo») y, tras cada despliegue, «Hay una nueva versión de PULSO» con el botón Actualizar (`shared/components/app-prompts`). La guía paso a paso para iPhone y Android (`shared/components/install-guide`) se abre desde ese aviso, desde la portada y desde «Instalar la app» en el pie. Con `ng serve` el service worker no se activa.

## Código

- `core/services/gym-api.ts`: tipos y llamadas a la API (`GymApi`).
- `core/services/business.ts`: configuración del negocio (marca blanca): nombre, color (variables CSS), términos («WOD», «Atletas») y módulos; se carga al arrancar; no se edita desde la web (se configura en la tabla `business_settings`).
- `core/config/gym-info.ts`: datos del gimnasio de ejemplo (`GYM_INFO`, ficticios).
- `core/utils/calendar.ts`: exportar una clase a .ics.

## Stack

Angular 22 **zoneless** con componentes standalone y signals · TypeScript · CSS propio con variables.
