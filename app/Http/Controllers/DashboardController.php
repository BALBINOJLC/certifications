<?php

namespace App\Http\Controllers;

use App\Models\Certification;
use App\Models\Certificate;
use App\Models\Company;
use Inertia\Inertia;

class DashboardController extends Controller
{
    public function index()
    {
        $stats = [
            'total_companies' => Company::count(),
            'active_companies' => Company::where('status', 'active')->count(),
            'certifications_pending' => Certification::where('status', Certification::STATUS_PENDING)->count(),
            'certifications_running' => Certification::where('status', Certification::STATUS_RUNNING)->count(),
            'certifications_completed' => Certification::where('status', Certification::STATUS_COMPLETED)->count(),
            'certifications_failed' => Certification::where('status', Certification::STATUS_FAILED)->count(),
            'expiring_certificates' => Certificate::where('is_active', true)
                ->where('expires_at', '<=', now()->addDays(30))
                ->count(),
        ];

        $recent_certifications = Certification::with(['company', 'certificate'])
            ->orderBy('updated_at', 'desc')
            ->limit(10)
            ->get()
            ->map(fn($c) => [
                'id' => $c->id,
                'company' => $c->company->razon_social,
                'rut' => $c->company->rut,
                'type' => $c->type,
                'type_label' => $c->getTypeLabel(),
                'status' => $c->status,
                'progress' => $c->getProgressPercentage(),
                'updated_at' => $c->updated_at->diffForHumans(),
            ]);

        return Inertia::render('Dashboard', [
            'stats' => $stats,
            'recentCertifications' => $recent_certifications,
        ]);
    }
}
