<?php

namespace App\Http\Middleware;

use Illuminate\Http\Request;
use Inertia\Middleware;

// `php artisan inertia:middleware`, then version() and share() below.
class HandleInertiaRequests extends Middleware
{
    protected $rootView = 'app';

    // The build manifest's hash in a real app (parent::version). Here the file
    // inertia-version, so a test can change it as a deploy would.
    public function version(Request $request): ?string
    {
        $file = base_path('inertia-version');

        return is_file($file) ? trim(file_get_contents($file)) : '';
    }

    // Shared data: on every page, next to the page's own props.
    public function share(Request $request): array
    {
        return [
            ...parent::share($request),
            'appName' => config('app.name'),
        ];
    }
}
