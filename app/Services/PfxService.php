<?php

namespace App\Services;

use App\Models\Certificate;
use App\Models\Company;
use App\SII\XmlSigner;
use Exception;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

/**
 * PFX Certificate Service
 * Migrated from: wasabil-api CompanyOnboardingService (PFX portion)
 */
class PfxService
{
    /**
     * Process and store a PFX certificate upload
     */
    public function upload(Company $company, UploadedFile $file, string $password): Certificate
    {
        // Read and validate PFX
        $pfxContent = file_get_contents($file->getRealPath());
        $signer = new XmlSigner($pfxContent, $password);

        if ($signer->isExpired()) {
            throw new Exception('El certificado PFX está expirado.');
        }

        // Store PFX file
        $path = "pfx/{$company->rut}/" . date('Ymd_His') . '.pfx';
        Storage::put($path, $pfxContent);

        // Deactivate previous certificates
        $company->certificates()->update(['is_active' => false]);

        // Create new certificate record
        return Certificate::create([
            'company_id' => $company->id,
            'pfx_path' => $path,
            'pfx_password' => $password,
            'owner_rut' => $signer->getOwnerRut(),
            'owner_name' => $signer->getOwnerName(),
            'issued_at' => $signer->getIssuedDate(),
            'expires_at' => $signer->getExpirationDate(),
            'is_active' => true,
        ]);
    }

    /**
     * Get XmlSigner instance from a certificate
     */
    public function getSigner(Certificate $certificate): XmlSigner
    {
        $pfxContent = Storage::get($certificate->pfx_path);
        return new XmlSigner($pfxContent, $certificate->pfx_password);
    }

    /**
     * Get PFX content as base64 (for sending to scraper)
     */
    public function getPfxBase64(Certificate $certificate): string
    {
        $pfxContent = Storage::get($certificate->pfx_path);
        return base64_encode($pfxContent);
    }

    /**
     * Check expiration of all active certificates
     */
    public function checkExpirations(): array
    {
        $expiring = Certificate::where('is_active', true)
            ->where('expires_at', '<=', now()->addDays(30))
            ->with('company')
            ->get();

        $results = [];
        foreach ($expiring as $cert) {
            $results[] = [
                'company' => $cert->company->razon_social,
                'rut' => $cert->company->rut,
                'owner' => $cert->owner_name,
                'expires_at' => $cert->expires_at->format('Y-m-d'),
                'days_left' => $cert->daysUntilExpiration(),
                'is_expired' => $cert->isExpired(),
            ];
        }

        return $results;
    }
}
