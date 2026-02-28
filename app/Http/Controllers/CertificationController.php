<?php

namespace App\Http\Controllers;

use App\Jobs\RunCertificationJob;
use App\Models\Certification;
use App\Models\Company;
use App\Services\CertificationStateMachine;
use Illuminate\Http\Request;
use Inertia\Inertia;

class CertificationController extends Controller
{
    public function index(Request $request)
    {
        $certifications = Certification::with(['company', 'certificate'])
            ->when($request->status, fn($q, $status) => $q->where('status', strtoupper($status)))
            ->when($request->type, fn($q, $type) => $q->where('type', $type))
            ->when($request->search, fn($q, $search) =>
                $q->whereHas('company', fn($q2) =>
                    $q2->where('razon_social', 'like', "%{$search}%")
                       ->orWhere('rut', 'like', "%{$search}%")
                )
            )
            ->orderBy('updated_at', 'desc')
            ->paginate(15)
            ->through(fn($c) => [
                'id' => $c->id,
                'company' => $c->company->razon_social,
                'company_rut' => $c->company->rut,
                'type' => $c->type,
                'type_label' => $c->getTypeLabel(),
                'status' => strtolower($c->status),
                'step' => $c->step,
                'total_steps' => $c->total_steps,
                'progress' => $c->getProgressPercentage(),
                'error_data' => $c->error_data,
                'created_at' => $c->created_at->format('Y-m-d H:i'),
                'updated_at' => $c->updated_at->diffForHumans(),
            ]);

        return Inertia::render('Certifications/Index', [
            'certifications' => $certifications,
            'filters' => $request->only('search', 'status', 'type'),
            'types' => Certification::TYPES,
        ]);
    }

    public function create()
    {
        $companies = Company::where('status', 'active')
            ->whereHas('activeCertificate')
            ->orderBy('razon_social')
            ->get(['id', 'rut', 'razon_social']);

        return Inertia::render('Certifications/Create', [
            'companies' => $companies,
            'types' => Certification::TYPES,
        ]);
    }

    public function store(Request $request)
    {
        $validated = $request->validate([
            'company_id' => 'required|exists:companies,id',
            'types' => 'required|array|min:1',
            'types.*' => 'in:' . implode(',', array_keys(Certification::TYPES)),
        ]);

        $company = Company::findOrFail($validated['company_id']);
        $certificate = $company->activeCertificate;

        if (!$certificate) {
            return back()->withErrors(['company_id' => 'La empresa no tiene un certificado PFX activo.']);
        }

        if ($certificate->isExpired()) {
            return back()->withErrors(['company_id' => 'El certificado PFX está expirado.']);
        }

        $created = [];
        foreach ($validated['types'] as $type) {
            $certification = Certification::create([
                'company_id' => $company->id,
                'certificate_id' => $certificate->id,
                'type' => $type,
                'status' => Certification::STATUS_PENDING,
            ]);

            RunCertificationJob::dispatch($certification->id);
            $created[] = $certification;
        }

        $firstId = $created[0]->id ?? null;

        return redirect()->route('certifications.show', $firstId)
            ->with('success', 'Certificación(es) creada(s) y en cola de procesamiento.');
    }

    public function show(Certification $certification)
    {
        $certification->load(['company', 'certificate', 'logs']);

        $stateMachine = app(CertificationStateMachine::class);
        $steps = $stateMachine->getSteps($certification->type);

        return Inertia::render('Certifications/Show', [
            'certification' => [
                'id' => $certification->id,
                'company' => [
                    'id' => $certification->company->id,
                    'rut' => $certification->company->rut,
                    'razon_social' => $certification->company->razon_social,
                ],
                'type' => $certification->type,
                'type_label' => $certification->getTypeLabel(),
                'status' => strtolower($certification->status),
                'step' => $certification->step,
                'total_steps' => $certification->total_steps,
                'progress' => $certification->getProgressPercentage(),
                'error_data' => $certification->error_data,
                'error_count' => $certification->error_count,
                'started_at' => $certification->started_at?->format('Y-m-d H:i:s'),
                'completed_at' => $certification->completed_at?->format('Y-m-d H:i:s'),
                'created_at' => $certification->created_at->format('Y-m-d H:i:s'),
            ],
            'steps' => $steps,
            'logs' => $certification->logs->map(fn($log) => [
                'id' => $log->id,
                'status' => strtolower($log->status),
                'step' => $log->step,
                'message' => $log->message,
                'created_at' => $log->created_at->format('Y-m-d H:i:s'),
            ]),
        ]);
    }

    public function retry(Certification $certification, CertificationStateMachine $stateMachine)
    {
        if (!$certification->isFailed()) {
            return back()->withErrors(['error' => 'Solo se pueden reintentar certificaciones fallidas.']);
        }

        $certification->update([
            'status' => Certification::STATUS_PENDING,
            'is_running' => false,
        ]);

        RunCertificationJob::dispatch($certification->id);

        return back()->with('success', 'Certificación reencolada para reintento.');
    }

    public function destroy(Certification $certification)
    {
        if ($certification->isRunning()) {
            return back()->withErrors(['error' => 'No se puede eliminar una certificación en ejecución.']);
        }

        $certification->delete();

        return redirect()->route('certifications.index')
            ->with('success', 'Certificación eliminada.');
    }
}
