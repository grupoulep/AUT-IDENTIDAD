# Fundación ULEP — Plataforma de Verificación de Identidad (KYC)

Aplicación web modular (React + TypeScript + Tailwind CSS + Express) para la generación de enlaces de verificación de identidad con expiración, captura documental y facial, y auditoría de expedientes.

## Despliegue desde GitHub

### Opción 1: Servidor Full-Stack (Recomendado para enlaces entre dispositivos)
Al conectar este repositorio a **Render**, **Railway**, **Fly.io** o un **VPS con Docker**, el servidor `server.ts` persiste los enlaces y archivos multimedia para que cualquier usuario pueda abrir `/verificar/:token` desde su teléfono móvil.

- **Render (Plan Free con Supabase permanente):**
  1. Crea un proyecto gratuito en [Supabase](https://supabase.com).
  2. En **SQL Editor** de Supabase, pega y ejecuta el archivo `supabase/schema.sql` (crea las tablas y el bucket privado `kyc-media` con seguridad RLS).
  3. En Render → **Environment**, agrega estas variables con los datos de **Project Settings → API** de tu proyecto Supabase:
     - `SUPABASE_URL`: URL de tu proyecto Supabase (`https://xxxx.supabase.co`).
     - `SUPABASE_SERVICE_ROLE_KEY`: clave `service_role` (solo en el servidor, nunca en el frontend).
     - `SUPABASE_STORAGE_BUCKET`: `kyc-media`.
  4. Al guardar, Render redespliega y toda la información, fotos, videos y sesiones quedarán guardadas de forma permanente aunque Render se reinicie o actualices la página.
- **Docker / VPS:**
  ```bash
  docker build -t fundacion-ulep-kyc .
  docker run -d -p 3000:3000 -v kyc_data:/app/data \
    -e ADMIN_EMAIL="fundacionulep@gmail.com" \
    -e ADMIN_PASSWORD="tu-clave-segura" \
    fundacion-ulep-kyc
  ```
- **Node.js 22+ directo:**
  ```bash
  npm ci
  npm run build
  NODE_ENV=production npm start
  ```

### Opción 2: GitHub Pages (Frontend estático)
El repositorio incluye `.github/workflows/deploy-pages.yml`:
1. En tu repositorio de GitHub ve a **Settings → Pages → Source** y selecciona **GitHub Actions**.
2. Al hacer push a `main`, el workflow compila y publica automáticamente con soporte de rutas SPA (`/verificar/:token`).
3. *(Opcional)* Si despliegas el backend `server.ts` en un servidor externo (por ejemplo Render), define la variable de repositorio `VITE_API_BASE_URL` en GitHub (**Settings → Secrets and variables → Actions → Variables**) apuntando a la URL del backend y `CORS_ORIGIN` en el backend con tu dominio de GitHub Pages. Sin backend externo, la aplicación usa `IndexedDB` local automáticamente.

## Variables de entorno
Consulta `.env.example` para ver todas las variables disponibles (`PORT`, `DATA_DIR`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `CORS_ORIGIN`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `VITE_BASE_PATH`, `VITE_API_BASE_URL`).
