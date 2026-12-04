#!/bin/sh
# Laravel PHP serving examples/client, in a container (podman or docker):
# `examples/laravel-php/serve.sh 8015 base64:<32 bytes>`. The first run creates
# the Laravel app (volume inertia-effect-ui-laravel); the files of this folder
# are copied over it on every start. public/hot and inertia-version stay here.
# php -S, not `artisan serve`: the latter drops APP_KEY from the environment.
set -eu
PORT=$1 KEY=$2
DIR=$(cd "$(dirname "$0")" && pwd)
RUN=$(command -v podman || command -v docker)
exec "$RUN" run --rm --init --network host -v "$DIR":/example:ro -v inertia-effect-ui-laravel:/app \
	-e APP_KEY="$KEY" -e APP_NAME=Example -e APP_ENV=local \
	docker.io/library/composer:2 sh -euc "
		[ -f /app/artisan ] || {
			composer create-project --no-interaction --quiet laravel/laravel:^13.0 /tmp/app
			cp -a /tmp/app/. /app/
			composer require --working-dir=/app --no-interaction --quiet inertiajs/inertia-laravel:^3.0
		}
		cd /example && cp -r app bootstrap routes resources /app/
		ln -sf /example/public/hot /app/public/hot
		ln -sf /example/inertia-version /app/inertia-version
		cd /app/public && exec php -S 127.0.0.1:$PORT ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php"
