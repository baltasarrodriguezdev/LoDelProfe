#!/usr/bin/env bash
set -Eeuo pipefail

image="${1:?Falta el URI de la imagen ECR}"
if [[ ! "$image" =~ ^609330996443[.]dkr[.]ecr[.]sa-east-1[.]amazonaws[.]com/lodelprofe-backend:sha-[0-9a-f]{40}$ ]]; then
  echo "Imagen ECR inesperada" >&2
  exit 2
fi

cd /home/ubuntu/LoDelProfe
env_file=deploy/aws/aws.env
compose_file=docker-compose.aws.yml
container=lodelprofe-aws-backend-1
registry=609330996443.dkr.ecr.sa-east-1.amazonaws.com
trap 'docker logout "$registry" >/dev/null 2>&1 || true' EXIT
old_image="$(sed -n 's/^BACKEND_IMAGE=//p' "$env_file" | tail -n 1)"
test -n "$old_image"
docker image inspect "$old_image" >/dev/null

changed=0
rollback() {
  trap - ERR
  if (( changed )); then
    echo "El despliegue falló; restaurando la imagen anterior"
    sed -i "s|^BACKEND_IMAGE=.*|BACKEND_IMAGE=$old_image|" "$env_file"
    if ! docker compose --env-file "$env_file" -f "$compose_file" --profile app up -d --no-deps backend; then
      echo "No se pudo reiniciar la imagen anterior" >&2
    fi
  fi
}
trap rollback ERR

aws ecr get-login-password --region sa-east-1 | docker login --username AWS --password-stdin "$registry" >/dev/null
docker pull "$image"
sed -i "s|^BACKEND_IMAGE=.*|BACKEND_IMAGE=$image|" "$env_file"
changed=1
docker compose --env-file "$env_file" -f "$compose_file" --profile app up -d --no-deps backend

for attempt in {1..30}; do
  state="$(docker inspect --format '{{.State.Health.Status}}' "$container" 2>/dev/null || true)"
  if [[ "$state" == healthy ]] && curl --fail --silent --show-error --max-time 5 http://127.0.0.1:3000/api/health >/dev/null; then
    trap - ERR
    echo "Backend saludable con $image"
    exit 0
  fi
  sleep 2
done

echo "La nueva imagen no quedó saludable" >&2
false
