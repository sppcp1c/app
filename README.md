# COORDINACIÓN — Repositorio documental institucional

Biblioteca digital para cargar, clasificar, buscar, visualizar y descargar documentos PDF, DOC, DOCX, XLS y XLSX.

```
app/
├── coordinacion/   Frontend: es lo único que se publica en GitHub Pages
├── backend/        Código de Google Apps Script
└── tests/          Pruebas automáticas (no se publican)
```

## Arquitectura

```
Navegador (GitHub Pages)  ──POST JSON──►  Apps Script (doPost)  ──►  Google Sheets «repo»  (registros)
  HTML + JS, sin secretos                 sesión + permisos     ──►  Google Drive privado  (archivos)
```

- El navegador nunca recibe enlaces ni ID de Drive. Los archivos pasan por el backend, que valida sesión y rol y registra el acceso antes de entregarlos.
- Los archivos viajan por fragmentos: la carga usa una sesión reanudable de Drive y la lectura, rangos de bytes. Así se evita el límite de 50 MB por solicitud de Apps Script. Al terminar se compara el SHA-256.
- Los documentos quedan en una carpeta por año. `_temporal` guarda cargas en curso y `_papelera`, los eliminados.

## Instalación

### 1. Backend en Google Apps Script

Use la cuenta de Google institucional que será dueña de los documentos.

1. Entre a <https://script.google.com> y cree un **Proyecto nuevo**.
2. En **Configuración del proyecto**, active **Mostrar el archivo de manifiesto "appsscript.json" en el editor**.
3. Reemplace el contenido de `appsscript.json` por el de `backend/appsscript.json`. Ajuste `timeZone` si no está en Argentina.
4. Cree un archivo de secuencia de comandos por cada `.gs` de `backend/`, con el mismo nombre, y pegue su contenido.
5. *(Opcional)* Si ya tiene la planilla o la carpeta, cargue sus ID en **Configuración del proyecto > Propiedades del script**:

   | Propiedad | Valor |
   |---|---|
   | `SPREADSHEET_ID` | ID de la planilla `repo` (en su URL, entre `/d/` y `/edit`) |
   | `DRIVE_FOLDER_ID` | ID de la carpeta de Drive (al final de su URL). Debe estar en **Restringido** |
   | `SESSION_TTL_MIN` | Minutos de inactividad para cerrar la sesión. Por defecto, 60 |

   Si no las carga, el paso siguiente crea la planilla y la carpeta, y guarda sus ID.
6. Elija la función **`_setup`**, pulse **Ejecutar** y autorice los permisos.
7. Abra **Registro de ejecución**: ahí figura la contraseña inicial del usuario `admin`. **Cámbiela al ingresar por primera vez.**
8. Ejecute una vez **`instalarMantenimiento`**: programa la limpieza diaria de cargas abandonadas.
9. **Implementar > Nueva implementación > Aplicación web**. Ejecutar como: **Yo**. Acceso: **Cualquier persona**. Copie la URL terminada en `/exec`.

> «Cualquier persona» permite llegar a la pantalla de ingreso; todo lo demás exige usuario y contraseña del sistema. Si su organización de Google Workspace no ofrece esa opción, debe habilitarla su administrador.

Para comprobarlo, abra la URL `/exec`: debe responder `"ok":true`.

### 2. Frontend en GitHub Pages

1. En `assets/js/config.js`, pegue la URL `/exec` en `API_URL`. Es el único dato que se configura en el frontend.
2. Suba a un repositorio de GitHub **el contenido de la carpeta `coordinacion/`**, incluido `.nojekyll`.
3. En el repositorio: **Settings > Pages > Deploy from a branch**, rama `main`, carpeta `/ (root)`.
4. Abra la dirección que informa GitHub e ingrese.

La interfaz publicada es pública, aunque los documentos no lo sean. No suba documentos, contraseñas ni ID de Google al repositorio.

### 3. Actualizar el sistema

- **Backend:** pegue los archivos nuevos, ejecute `_setup` y use **Implementar > Administrar implementaciones > Editar > Nueva versión**. Así se conserva la URL.
- **Nueva columna:** agréguela al final de la lista en `SCHEMAS` (`Config.gs`) y ejecute `_setup`. Nunca borra ni pisa registros.

## Roles y acceso por área

El **área** del usuario define qué documentos ve; el **rol**, qué puede hacer con ellos.

| Usuario | Documentos que ve |
|---|---|
| Rol Admin maestro | Todos |
| Área Coordinación | Todos |
| Áreas Criminológica y Consejo | Todos, menos las áreas que Coordinación les oculte |
| Cualquier otra área | Sólo los de su área |
| Sin área asignada | Ninguno |

| Acción | Administrador | Operador | Consulta | Admin maestro |
|---|:-:|:-:|:-:|:-:|
| Buscar y visualizar lo que alcanza | Sí | Sí | Sí | Sí |
| Descargar | Sí | Sí | Si se autoriza en su usuario | — |
| Cargar | En las áreas que ve | En su área (Coordinación: en todas) | — | — |
| Editar metadatos | De lo que ve | Los propios, si están activos | — | — |
| Archivar, eliminar, restaurar | De lo que ve | — | — | — |
| Áreas, usuarios, auditoría, configuración | Sí | — | — | — |
| Restringir a Criminológica y Consejo | Si es de Coordinación | Si es de Coordinación | — | — |

- Las restricciones se administran en **Acceso por área**, visible sólo para Coordinación. Un área nueva es visible para Criminológica y Consejo hasta que Coordinación la oculte.
- La búsqueda, los totales, los gráficos y la auditoría sólo muestran información de los documentos que el usuario alcanza.
- Un administrador puede cambiar el área de cualquier usuario, incluso la suya, y así ampliar lo que ve. Ese cambio queda auditado. Asigne ese rol sólo a personal de Coordinación o de su confianza.
- Los permisos especiales dependen de la columna `Perfil` de la pestaña `Areas`, no del nombre: puede renombrar un área sin perderlos.
- Si actualiza una instalación anterior, ejecute `_setup` y asigne un área a cada usuario: hasta entonces no verán documentos.
- Quien puede visualizar recibe el contenido en su navegador. Quitar la descarga oculta el botón y bloquea esa operación, pero no impide que una persona con conocimientos técnicos conserve lo que ve.
- **Eliminar** envía a la papelera del sistema, de donde un administrador puede restaurar. La eliminación definitiva es un segundo paso y deja el archivo 30 días en la papelera de Drive.

## Seguridad

- Contraseñas: PBKDF2-SHA256 con 210.000 iteraciones, sal por usuario y un secreto adicional (`APP_PEPPER`) en Propiedades del script. **No borre `APP_PEPPER`**: ninguna contraseña volvería a funcionar.
- Sesiones: en la memoria del servidor (CacheService), nunca en Sheets. Vencen por inactividad y, como máximo, a las 10 horas. Cinco intentos fallidos bloquean el usuario 15 minutos.
- Quien tenga acceso a la planilla, a la carpeta de Drive o al proyecto de Apps Script puede ver los datos sin pasar por el sistema ni por la auditoría. No los comparta.

### Si se pierde la contraseña del único administrador

En la pestaña `Usuarios`, cambie el valor de `Usuario` de esa fila por otro (por ejemplo, `admin-anterior`). Agregue esta función al final de `Usuarios.gs`, ejecútela, lea la contraseña en el registro y borre la función:

```js
function recuperarAdmin() {
  const clave = _claveAleatoria();
  _conBloqueo(function () { _agregarFila('Usuarios', _nuevoUsuario('Administrador', 'admin', clave, ROL.ADMIN, true, _idAreaCoordinacion())); });
  console.log(clave);
}
```

## Funcionamiento y límites

- **Tamaño por archivo:** 50 MB por defecto; se cambia en Configuración, hasta 500 MB.
- **Búsqueda dentro de los archivos:** usa el índice de Google Drive. Un documento nuevo puede tardar en aparecer por su contenido; por título, descripción y palabras clave aparece de inmediato.
- **DOC:** se convierte a PDF con Google Docs mediante una copia temporal que se borra. Si la conversión falla, el visor lo informa y ofrece la descarga.
- **DOCX:** se muestra el contenido (títulos, listas, tablas, imágenes), no la diagramación exacta.
- **Archivos con contraseña:** los DOCX y XLSX protegidos se rechazan al cargar; los PDF protegidos se guardan, pero no se previsualizan.
- **Cambios a mano en la planilla:** pueden tardar hasta 5 minutos en verse.
- **Cuotas de Google:** Apps Script limita las ejecuciones simultáneas y diarias según el tipo de cuenta: <https://developers.google.com/apps-script/guides/services/quotas>.

## Pruebas y uso local

Requiere Node.js 20 o posterior. No usan su cuenta de Google: ejecutan el backend real sobre servicios emulados en memoria.

```
node --test tests/backend.test.js
node tests/servidor.js
```

El segundo comando abre el sistema en `http://localhost:8080` y muestra la contraseña de prueba. Los datos se pierden al cerrarlo.

## Problemas frecuentes

| Mensaje | Qué revisar |
|---|---|
| Falta configurar API_URL | Paso 2.1 |
| No se pudo conectar con el servidor | Que `API_URL` termine en `/exec` y el acceso sea «Cualquier persona» |
| El sistema no está configurado | Ejecutar `_setup` |
| Google Drive rechazó la operación | Espacio disponible, permisos y que el servicio avanzado **Drive** figure en el proyecto |
| Error interno con referencia | Buscar la referencia en **Ejecuciones**, en Apps Script |
