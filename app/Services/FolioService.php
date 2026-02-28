<?php

namespace App\Services;

use App\Models\Company;
use App\Models\Folio;
use App\SII\FolioReader;

/**
 * Folio Service
 * Migrated from: wasabil-api FoliosService
 */
class FolioService
{
    /**
     * Store folios from CAF XML
     */
    public function storeFromCafXml(Company $company, string $cafXml, string $environment = 'certification'): Folio
    {
        $reader = new FolioReader($cafXml);

        return Folio::create([
            'company_id' => $company->id,
            'dte_type' => $reader->getDteType(),
            'from_number' => $reader->getFrom(),
            'to_number' => $reader->getTo(),
            'caf_xml' => $cafXml,
            'environment' => $environment,
            'status' => 'active',
        ]);
    }

    /**
     * Get active folios for a company and DTE type
     */
    public function getActiveFolios(Company $company, int $dteType, string $environment = 'certification'): ?Folio
    {
        return Folio::where('company_id', $company->id)
            ->where('dte_type', $dteType)
            ->where('environment', $environment)
            ->where('status', 'active')
            ->latest()
            ->first();
    }

    /**
     * Get folios data structured for certification builders
     */
    public function getFoliosForCertification(Company $company, array $dteTypes): array
    {
        $folios = [];

        foreach ($dteTypes as $type) {
            $folio = $this->getActiveFolios($company, $type);
            if ($folio) {
                $folios[$type] = [
                    'NroFolio' => $folio->from_number,
                    'xml' => $folio->caf_xml,
                ];
            }
        }

        return $folios;
    }

    /**
     * Get all folios for a company grouped by DTE type
     */
    public function listByCompany(Company $company): array
    {
        return Folio::where('company_id', $company->id)
            ->orderBy('dte_type')
            ->orderBy('created_at', 'desc')
            ->get()
            ->groupBy('dte_type')
            ->toArray();
    }
}
