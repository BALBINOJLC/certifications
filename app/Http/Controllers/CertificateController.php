<?php

namespace App\Http\Controllers;

use App\Models\Certificate;
use App\Models\Company;
use App\Services\PfxService;
use Illuminate\Http\Request;
use Inertia\Inertia;

class CertificateController extends Controller
{
    public function index()
    {
        $certificates = Certificate::with('company')
            ->where('is_active', true)
            ->orderBy('expires_at')
            ->get()
            ->map(fn($cert) => [
                'id' => $cert->id,
                'company' => $cert->company->razon_social,
                'company_rut' => $cert->company->rut,
                'company_id' => $cert->company->id,
                'owner_name' => $cert->owner_name,
                'owner_rut' => $cert->owner_rut,
                'expires_at' => $cert->expires_at->format('Y-m-d'),
                'days_left' => $cert->daysUntilExpiration(),
                'is_expired' => $cert->isExpired(),
                'created_at' => $cert->created_at->format('Y-m-d H:i'),
            ]);

        return Inertia::render('Certificates/Index', [
            'certificates' => $certificates,
        ]);
    }

    public function upload(Company $company)
    {
        return Inertia::render('Certificates/Upload', [
            'company' => [
                'id' => $company->id,
                'rut' => $company->rut,
                'razon_social' => $company->razon_social,
            ],
        ]);
    }

    public function store(Request $request, Company $company, PfxService $pfxService)
    {
        $request->validate([
            'pfx_file' => 'required|file|max:10240',
            'pfx_password' => 'required|string',
        ]);

        try {
            $certificate = $pfxService->upload(
                $company,
                $request->file('pfx_file'),
                $request->pfx_password
            );

            return redirect()->route('companies.show', $company)
                ->with('success', "Certificado subido. Titular: {$certificate->owner_name}. Vence: {$certificate->expires_at->format('Y-m-d')}");
        } catch (\Exception $e) {
            return back()->withErrors(['pfx_file' => $e->getMessage()]);
        }
    }
}
