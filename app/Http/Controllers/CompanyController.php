<?php

namespace App\Http\Controllers;

use App\Models\Company;
use App\Services\PfxService;
use Illuminate\Http\Request;
use Inertia\Inertia;

class CompanyController extends Controller
{
    public function index(Request $request)
    {
        $companies = Company::withCount('certifications')
            ->with('activeCertificate')
            ->when($request->search, fn($q, $search) =>
                $q->where('razon_social', 'like', "%{$search}%")
                  ->orWhere('rut', 'like', "%{$search}%")
            )
            ->orderBy('razon_social')
            ->paginate(15)
            ->through(fn($company) => [
                'id' => $company->id,
                'rut' => $company->rut,
                'razon_social' => $company->razon_social,
                'giro' => $company->giro,
                'status' => $company->status,
                'environment' => $company->environment,
                'certifications_count' => $company->certifications_count,
                'certificate_expires' => $company->activeCertificate?->expires_at?->format('Y-m-d'),
                'certificate_days_left' => $company->activeCertificate?->daysUntilExpiration(),
            ]);

        return Inertia::render('Companies/Index', [
            'companies' => $companies,
            'filters' => $request->only('search'),
        ]);
    }

    public function create()
    {
        return Inertia::render('Companies/Create');
    }

    public function store(Request $request, PfxService $pfxService)
    {
        $validated = $request->validate([
            'rut' => 'required|string|max:12|unique:companies,rut',
            'razon_social' => 'required|string|max:255',
            'giro' => 'nullable|string|max:255',
            'direccion' => 'nullable|string|max:255',
            'comuna' => 'nullable|string|max:100',
            'ciudad' => 'nullable|string|max:100',
            'telefono' => 'nullable|string|max:20',
            'email' => 'nullable|email|max:255',
            'codigo_actividad' => 'nullable|string',
            'resolution_date' => 'nullable|date',
            'resolution_number' => 'nullable|integer',
            'pfx_file' => 'nullable|file|max:10240',
            'pfx_password' => 'nullable|string',
        ]);

        $company = Company::create(collect($validated)->except(['pfx_file', 'pfx_password'])->toArray());

        // Upload PFX if provided
        if ($request->hasFile('pfx_file') && $request->pfx_password) {
            $pfxService->upload($company, $request->file('pfx_file'), $request->pfx_password);
        }

        return redirect()->route('companies.show', $company)
            ->with('success', 'Empresa creada exitosamente.');
    }

    public function show(Company $company)
    {
        $company->load(['activeCertificate', 'certifications' => fn($q) => $q->latest()->limit(20)]);

        return Inertia::render('Companies/Show', [
            'company' => [
                'id' => $company->id,
                'rut' => $company->rut,
                'razon_social' => $company->razon_social,
                'giro' => $company->giro,
                'direccion' => $company->direccion,
                'comuna' => $company->comuna,
                'ciudad' => $company->ciudad,
                'telefono' => $company->telefono,
                'email' => $company->email,
                'codigo_actividad' => $company->codigo_actividad,
                'resolution_date' => $company->resolution_date?->format('Y-m-d'),
                'resolution_number' => $company->resolution_number,
                'environment' => $company->environment,
                'status' => $company->status,
                'certificate' => $company->activeCertificate ? [
                    'id' => $company->activeCertificate->id,
                    'owner_name' => $company->activeCertificate->owner_name,
                    'owner_rut' => $company->activeCertificate->owner_rut,
                    'expires_at' => $company->activeCertificate->expires_at->format('Y-m-d'),
                    'days_left' => $company->activeCertificate->daysUntilExpiration(),
                    'is_expired' => $company->activeCertificate->isExpired(),
                ] : null,
                'certifications' => $company->certifications->map(fn($c) => [
                    'id' => $c->id,
                    'type' => $c->type,
                    'type_label' => $c->getTypeLabel(),
                    'status' => $c->status,
                    'progress' => $c->getProgressPercentage(),
                    'created_at' => $c->created_at->format('Y-m-d H:i'),
                ]),
            ],
        ]);
    }

    public function edit(Company $company)
    {
        return Inertia::render('Companies/Create', [
            'company' => $company,
        ]);
    }

    public function update(Request $request, Company $company)
    {
        $validated = $request->validate([
            'razon_social' => 'required|string|max:255',
            'giro' => 'nullable|string|max:255',
            'direccion' => 'nullable|string|max:255',
            'comuna' => 'nullable|string|max:100',
            'ciudad' => 'nullable|string|max:100',
            'telefono' => 'nullable|string|max:20',
            'email' => 'nullable|email|max:255',
            'codigo_actividad' => 'nullable|string',
            'resolution_date' => 'nullable|date',
            'resolution_number' => 'nullable|integer',
        ]);

        $company->update($validated);

        return redirect()->route('companies.show', $company)
            ->with('success', 'Empresa actualizada.');
    }

    public function destroy(Company $company)
    {
        $company->delete();

        return redirect()->route('companies.index')
            ->with('success', 'Empresa eliminada.');
    }
}
