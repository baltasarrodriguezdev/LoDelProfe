# Actualizar el backend de AWS con cuentas por email (Resend)

El backend publicado en `api.lodelprofe.com` es anterior al commit `74447` y no tiene las rutas `/api/auth/email-*` (responden 404). Esta guia lo actualiza sin tocar el resto de la configuracion de `README.md`.

## Que cambia en la base de datos

Las migraciones `20261025000000_email_accounts_and_booking_requests` y `20261025010000_email_verification_codes` son aditivas, pero hacen esto con datos existentes:

- Todas las cuentas actuales quedan marcadas como `legacyAccount = true`. Las cuentas activas, no bloqueadas y con telefono quedan con la reserva aprobada (`LEGACY_MIGRATION`).
- Las reservas web `PENDING` con retencion vigente y codigo se convierten en `booking_requests` y la reserva original pasa a `CANCELLED` con el motivo "Solicitud migrada a nuevo flujo sin retencion".
- Se agregan las columnas `email`, `emailVerifiedAt`, `bookingApprovedAt`, `bookingApprovalMethod` y la tabla `email_tokens`.

La conversion de reservas no se revierte con una imagen anterior: si hay que volver atras con datos, se restaura el respaldo del paso 1.

Conviene hacerlo en un horario sin reservas pendientes.

## 1. Respaldo (en la EC2)

```bash
docker compose --env-file deploy/aws/aws.env -f docker-compose.aws.yml exec -T mysql sh -lc \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -uroot --single-transaction --routines la_cancha_del_profe' \
  > "backup-antes-email-$(date +%Y%m%d-%H%M).sql"
ls -lh backup-antes-email-*.sql
```

El archivo no puede quedar vacio. Guardarlo fuera de la EC2 tambien.

## 2. Construir y publicar la imagen (fuera de la EC2)

Desde la raiz del proyecto, con la sesion de AWS ya iniciada:

```bash
export ECR_IMAGE="<cuenta>.dkr.ecr.<region>.amazonaws.com/<repositorio>:email-$(git rev-parse --short HEAD)"
docker buildx build --platform linux/amd64 -f backend/Dockerfile -t "$ECR_IMAGE" --push backend
echo "$ECR_IMAGE"
```

Usar un tag nuevo (no `latest`) para poder volver al anterior.

## 3. Configurar en la EC2

Editar `deploy/aws/aws.env` (queda solo en la EC2, permisos 600):

- `BACKEND_IMAGE`: el tag nuevo del paso 2. Anotar el valor anterior para poder volver.
- `RESEND_API_KEY`: clave de Resend.
- `EMAIL_FROM`: por ejemplo `"Lo del Profe <cuentas@notificaciones.lodelprofe.com>"`. El dominio tiene que estar verificado en Resend (SPF y DKIM).

Si `RESEND_API_KEY` o `EMAIL_FROM` quedan vacias, el backend en produccion responde 503 "El correo todavia no esta configurado" en esas rutas.

## 4. Login a ECR, migrar y reiniciar (en la EC2)

```bash
aws ecr get-login-password --region <region> | docker login --username AWS --password-stdin <cuenta>.dkr.ecr.<region>.amazonaws.com

docker compose --env-file deploy/aws/aws.env -f docker-compose.aws.yml --profile app run --rm backend \
  npx --no-install prisma migrate deploy

docker compose --env-file deploy/aws/aws.env -f docker-compose.aws.yml --profile app up -d backend
curl --fail http://127.0.0.1:3000/api/health
```

`pull_policy: always` baja la imagen nueva al hacer `up -d`. Cloudflare Tunnel en la EC2 no cambia.

## 5. Verificar desde afuera

Las rutas nuevas tienen que dejar de dar 404 (con cuerpo vacio responden 400):

```bash
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://api.lodelprofe.com/api/auth/email-verification/confirm \
  -H "content-type: application/json" -d "{}"
```

Esperado: `400`. Despues, probar con una cuenta propia: registrarse con un email real, recibir el codigo y confirmarlo; luego "Reenviar codigo" y la recuperacion de contrasena.

## 6. Publicar el frontend

Recien con el paso 5 verificado, desplegar el front de la rama `deploy/aws-ec2` (incluye las pantallas de email y el proxy de `/api`):

```bash
cd frontend
npm run build
npx wrangler deploy
```

La version del Worker anterior a este cambio es `e529acc2-b5be-4f20-8a5e-5be5bd609008`; con `npx wrangler rollback <version>` se vuelve a ella.

## Volver atras

1. `BACKEND_IMAGE` al tag anterior y `up -d backend`.
2. Si hace falta recuperar los datos previos a la migracion, restaurar el respaldo del paso 1 con el backend detenido.
