<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;

Route::get('/', fn () => Inertia::render('Home', [
    'server' => 'Laravel PHP',
    'time' => now()->format('Y-m-d\TH:i:s.uP'),
]));

Route::get('/contact', fn () => Inertia::render('Contact'));

Route::post('/contact', function (Request $request) {
    // Invalid → back to /contact, errors in props.errors.
    $request->validate([
        'name' => 'required',
        'email' => 'required|email',
        'topic' => 'required|in:sales,support',
        'terms' => 'accepted',
    ]);

    return redirect('/');
});
