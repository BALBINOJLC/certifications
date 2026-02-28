<?php

namespace App\Http\Controllers;

use App\Models\Company;
use App\Models\Folio;
use App\Services\FolioService;
use Illuminate\Http\Request;
use Inertia\Inertia;

class FolioController extends Controller
{
    public function index(Request $request, FolioService $folioService)
    {
        $folios = Folio::with('company')
            ->when($request->company_id, fn($q, $id) => $q->where('company_id', $id))
            ->when($request->dte_type, fn($q, $type) => $q->where('dte_type', $type))
            ->orderBy('created_at', 'desc')
            ->paginate(20)
            ->through(fn($folio) => [
                'id' => $folio->id,
                'company' => $folio->company->razon_social,
                'company_rut' => $folio->company->rut,
                'dte_type' => $folio->dte_type,
                'dte_label' => $folio->getDteLabel(),
                'from_number' => $folio->from_number,
                'to_number' => $folio->to_number,
                'quantity' => $folio->getQuantity(),
                'environment' => $folio->environment,
                'status' => $folio->status,
                'created_at' => $folio->created_at->format('Y-m-d H:i'),
            ]);

        $companies = Company::where('status', 'active')->orderBy('razon_social')->get(['id', 'razon_social']);

        return Inertia::render('Folios/Index', [
            'folios' => $folios,
            'companies' => $companies,
            'dteLabels' => Folio::DTE_LABELS,
            'filters' => $request->only('company_id', 'dte_type'),
        ]);
    }
}
