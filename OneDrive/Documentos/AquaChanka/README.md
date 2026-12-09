# AquaChanka

Aplicación web inicial para el control de matrículas y asistencias de la Academia de Natación AquaChanka.

## Espacios principales

- `/administracion`: alumnos inscritos y seguimiento de alumnos con 3 o más faltas consecutivas o un mes sin asistir; permite marcar si ya se llamó al apoderado.
- `/entrenador`: lista de una clase y marcado de presente, tardanza o ausencia.
- `/inscripcion`: ficha para registrar al alumno, su apoderado y los datos solicitados de matrícula.

La app pide inicio de sesión con Firebase Authentication y valida el rol en `usuarios/{uid}`. Inscripción guarda solicitudes; Administración puede definir clases y tarifas, aprobar solicitudes, y revisar alumnos, asistencias y alertas desde Firestore. El entrenador marca asistencia para sus clases asignadas.

## Instalar en el celular

AquaChanka está preparada como PWA: no necesita una APK ni publicarse en una tienda. El entrenador abre la página publicada por HTTPS y la instala desde el botón de su pantalla o desde el menú del navegador. En iPhone/iPad se usa Safari → Compartir → Añadir a pantalla de inicio. `npm start` sirve para desarrollo; la opción de instalación se verifica en una compilación de producción publicada por HTTPS.

Para previsualizar el modo PWA en la computadora, usa `npm run start:pwa`. Para instalarla en el celular, primero hay que publicarla con HTTPS, por ejemplo en Firebase Hosting.

El Service Worker guarda los archivos de la aplicación para abrirla más rápido y cargar la interfaz instalada. Las listas y asistencias aún requieren conexión y todavía no se sincronizan sin internet.

## Abrir y ejecutar

1. Abre esta carpeta en Visual Studio Code.
2. Abre una terminal en la carpeta del proyecto.
3. Ejecuta `npm install` si Visual Studio Code no encuentra los paquetes.
4. Ejecuta `npm start` y abre la dirección local que aparece en la terminal.

## Configurar acceso de usuarios

1. En Firebase Console → Authentication → Sign-in method, activa **Correo/contraseña**.
2. En Authentication → Users, crea una cuenta para el administrador.
3. Copia el UID de esa cuenta. En Firestore crea `usuarios/{UID}` usando exactamente el UID como ID del documento.
4. Agrega al perfil campos como `activo: true`, `rol: "ADMINISTRADOR"`, `nombres`, `apellidos`, `dni` y `telefono`.
5. En Authentication → Settings → Authorized domains, confirma que esté `aquachanka-a5056.web.app` (y `localhost` para desarrollo local).
6. Publicación: cada cambio que llega a `main` en GitHub se compila y se publica solo (GitHub Actions, `.github/workflows/firebase-deploy.yml`), con la página y las reglas de Firestore. Necesita el secreto `FIREBASE_SERVICE_ACCOUNT` en GitHub. Para publicar a mano: `npm run build` y luego `npx firebase-tools deploy --only hosting,firestore:rules --project aquachanka-a5056`.

Dirección de la página: https://aquachanka-a5056.web.app

El perfil de rol se crea desde Firebase Console porque la app no permite que un usuario se otorgue permisos. Para añadir entrenadores, crea primero su usuario en Authentication y después su documento `usuarios/{UID}` con `rol: "ENTRENADOR"` y `activo: true`. Después usa Administración → Crear clase y Tarifas oficiales. Registra los precios reales por sede, nivel y frecuencia semanal. La aprobación requiere clase coincidente, tarifa vigente y pago inicial de al menos el 50%; crea alumno, apoderado, matrícula, pago y su lugar en `clases/{id}/lista`. La asistencia diaria se guarda en `clases/{id}/asistencias`. Nunca compartas contraseñas ni claves privadas. La configuración web de Angular identifica el proyecto; las reglas de Firestore controlan los permisos.

## Colecciones previstas

- `usuarios/{uid}`: perfil y rol (`ADMINISTRADOR`, `ENCARGADO_ASISTENCIAS` o `ENTRENADOR`); la contraseña se gestiona en Firebase Authentication.
- `alumnos/{id}` y `apoderados/{id}`: perfiles personales y referencias entre alumno y tutor.
- `matriculas/{id}` y `pagos/{id}`: matrícula y pagos asociados por `matriculaId`.
- `sedes/{id}` y `sedes/{id}/piscinas/{id}`: sedes y piscinas disponibles.
- `niveles/{id}`, `clases/{id}`, `clases/{id}/lista/{alumnoId}`, `clases/{id}/asistencias/{id}`, `tarifas/{id}` y `descuentos/{id}`: niveles, horario/entrenador, listas, sesiones y precios vigentes.
- `alertas/{id}`: faltas consecutivas o un mes sin asistir, estado de atención y referencias a las asistencias que la originaron.
- `avisos/{id}`: historial de notificaciones a apoderados, estado del envío e intentos para evitar duplicados.
- `historialCambios/{id}`: usuario, fecha, entidad y valores anteriores/nuevos para la trazabilidad.

Los documentos guardan referencias por ID en vez de copiar perfiles relacionados. Los estados definidos en el modelo están tipados en `src/app/core/models.ts`; el conteo de faltas consecutivas está en `src/app/core/attendance-rules.ts`.

## Elección de base de datos

Se usará Cloud Firestore (NoSQL), como indica la presentación sobre la base de datos y tu requisito. Los diagramas UML mencionan MySQL en el despliegue, pero el mismo texto presenta esa tecnología como una propuesta ajustable. El modelo Firestore conserva las entidades del UML usando colecciones, documentos y subcolecciones.

El servicio está en `src/app/core/firebase.service.ts`; autenticación y roles, en `src/app/core/auth.service.ts`; reglas, en `firestore.rules`. Las solicitudes se guardan en `inscripciones/{id}` y solo pueden leerlas o crearlas administradores. Una solicitud pendiente no se convierte en matrícula hasta que el administrador seleccione su clase y tarifa vigentes.

## Seguridad

Las reglas de `firestore.rules` exigen un perfil activo y limitan las solicitudes y datos personales al rol de administración. El entrenador solo puede consultar los nombres de su lista y guardar asistencias de las clases asignadas a su UID. Los perfiles de usuario no pueden modificarse desde la app cliente. La aprobación de solicitudes, matrículas, pagos, asistencia y seguimiento manual del apoderado se guardan en Firestore. El envío automático por WhatsApp sigue pendiente.
