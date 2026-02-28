<?php

use App\Http\Controllers\CertificateController;
use App\Http\Controllers\CertificationController;
use App\Http\Controllers\CompanyController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\FolioController;
use App\Http\Controllers\ProfileController;
use Illuminate\Support\Facades\Route;

// Redirect root to dashboard
Route::redirect('/', '/dashboard');

Route::middleware(['auth', 'verified'])->group(function () {
    // Dashboard
    Route::get('/dashboard', [DashboardController::class, 'index'])->name('dashboard');

    // Companies
    Route::resource('companies', CompanyController::class);

    // Certificates (PFX)
    Route::get('/certificates', [CertificateController::class, 'index'])->name('certificates.index');
    Route::get('/companies/{company}/certificates/upload', [CertificateController::class, 'upload'])->name('certificates.upload');
    Route::post('/companies/{company}/certificates', [CertificateController::class, 'store'])->name('certificates.store');

    // Certifications
    Route::resource('certifications', CertificationController::class)->except(['edit', 'update']);
    Route::post('/certifications/{certification}/retry', [CertificationController::class, 'retry'])->name('certifications.retry');

    // Folios
    Route::get('/folios', [FolioController::class, 'index'])->name('folios.index');

    // Profile
    Route::get('/profile', [ProfileController::class, 'edit'])->name('profile.edit');
    Route::patch('/profile', [ProfileController::class, 'update'])->name('profile.update');
    Route::delete('/profile', [ProfileController::class, 'destroy'])->name('profile.destroy');
});

require __DIR__.'/auth.php';
