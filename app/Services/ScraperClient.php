<?php

namespace App\Services;

use Exception;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Scraper Client - HTTP client to communicate with the Node.js Puppeteer scraper
 * Migrated from: wasabil-api SIIScrapperService
 */
class ScraperClient
{
    private string $baseUrl;

    public function __construct()
    {
        $this->baseUrl = rtrim(config('services.scraper.url', env('SCRAPER_URL', 'http://scraper:3099')), '/');
    }

    /**
     * Check if scraper is healthy
     */
    public function health(): bool
    {
        try {
            $response = Http::timeout(5)->get("{$this->baseUrl}/health");
            return $response->ok() && ($response->json('status') === 'ok');
        } catch (\Throwable $e) {
            return false;
        }
    }

    /**
     * Create SII inscription for certification
     */
    public function createInscription(string $rut, string $certFile, string $certPass): array
    {
        return $this->post('/sii/createInscription', [
            'rutEnterprise' => $rut,
            'certFile' => $certFile,
            'certPass' => $certPass,
        ]);
    }

    /**
     * Verify books in SII
     */
    public function verificationsBooks(string $rut, string $certFile, string $certPass): array
    {
        return $this->post('/sii/verificationsBooks', [
            'rut' => $rut,
            'certFile' => $certFile,
            'certPass' => $certPass,
        ]);
    }

    /**
     * Check if enterprise is active in SII
     */
    public function hasEnterpriseActive(string $rut, string $certFile, string $certPass): array
    {
        return $this->post('/sii/hasEnterpriseActive', [
            'rut' => $rut,
            'certFile' => $certFile,
            'certPass' => $certPass,
        ]);
    }

    /**
     * Get folios for certification
     */
    public function obtainFoliosCertifications(
        string $rut,
        string $certFile,
        string $certPass,
        array $dteContents,
        array $dtesType,
        string $actionType = 'create'
    ): array {
        return $this->post('/sii/obtainFoliosCertifications', [
            'rut' => $rut,
            'certFile' => $certFile,
            'certPass' => $certPass,
            'dte_contents' => $dteContents,
            'dtesType' => $dtesType,
            'actionType' => $actionType,
        ]);
    }

    /**
     * Annulate folios for certification
     */
    public function annulateFoliosCertifications(
        string $rut,
        string $certFile,
        string $certPass,
        array $dteContents,
        int $docType
    ): array {
        return $this->post('/sii/annulateFoliosCertifications', [
            'rut' => $rut,
            'certFile' => $certFile,
            'certPass' => $certPass,
            'dte_contents' => $dteContents,
            'docType' => $docType,
        ]);
    }

    /**
     * Obtain TXT file for FDC set
     */
    public function obtainTxtFdc(string $rut, string $certFile, string $certPass, string $typeSet): array
    {
        return $this->post('/sii/obtainTxtFdc', [
            'rut' => $rut,
            'certFile' => $certFile,
            'certPass' => $certPass,
            'typeSet' => $typeSet,
        ]);
    }

    /**
     * Declare advance for FDC set
     */
    public function declareAdvanceFdcSet(string $rut, string $trackId, string $certFile, string $certPass): array
    {
        return $this->post('/sii/declareAdvanceFdcSet', [
            'rut' => $rut,
            'trackId' => $trackId,
            'certPfxFile' => $certFile,
            'certPfxPass' => $certPass,
        ]);
    }

    /**
     * Declare advance for basic set
     */
    public function declareAdvanceBasicSet(string $rut, array $tracksId, string $certFile, string $certPass): array
    {
        return $this->post('/sii/declareAdvanceBasicSet', [
            'rut' => $rut,
            'tracksId' => $tracksId,
            'certPfxFile' => $certFile,
            'certPfxPass' => $certPass,
        ]);
    }

    /**
     * Confirm declaration button
     */
    public function declareButtonForConfirmation(string $rut, string $trackId, string $certFile, string $certPass): array
    {
        return $this->post('/sii/processButtonAdvanceSecondSet', [
            'rut' => $rut,
            'trackId' => $trackId,
            'certPfxFile' => $certFile,
            'certPfxPass' => $certPass,
        ]);
    }

    /**
     * Request interchange set
     */
    public function requestInterchangeSet(string $rut, string $certFile, string $certPass): array
    {
        return $this->post('/sii/requestInterchangeSet', [
            'rut' => $rut,
            'certFile' => $certFile,
            'certPass' => $certPass,
        ]);
    }

    /**
     * Upload interchange set
     */
    public function uploadInterchangeSet(string $rut, string $certFile, string $certPass, array $files): array
    {
        return $this->post('/sii/uploadInterchangeSet', [
            'rut' => $rut,
            'certFile' => $certFile,
            'certPass' => $certPass,
            'interchange_files' => $files,
        ]);
    }

    /**
     * Upload printed samples (PDFs)
     */
    public function uploadPrintedSamples(
        string $rut,
        string $certFile,
        string $certPass,
        string $rutSupplier,
        string $dvSupplier,
        array $pdfArrays
    ): array {
        $compressed = base64_encode(gzcompress(json_encode($pdfArrays)));

        return $this->post('/sii/uploadPrintedSamples', [
            'rut' => $rut,
            'certPfxFile' => $certFile,
            'certPfxPass' => $certPass,
            'rutsupplier' => $rutSupplier,
            'dvsupplier' => $dvSupplier,
            'pdfArrays' => $compressed,
        ]);
    }

    /**
     * Declare certification
     */
    public function declaringCertification(string $rut, string $certFile, string $certPass, string $typeSet): array
    {
        return $this->post('/sii/declaringCertification', [
            'rut' => $rut,
            'certPfxFile' => $certFile,
            'certPfxPass' => $certPass,
            'typeSet' => $typeSet,
        ]);
    }

    /**
     * Request electronic bill set
     */
    public function requestElectronicBillSet(string $rut, string $certFile, string $certPass): array
    {
        return $this->post('/sii/requestElectronicBillSet', [
            'rutEnterprise' => $rut,
            'certFile' => $certFile,
            'certPass' => $certPass,
        ]);
    }

    /**
     * Get onboarding validations
     */
    public function getValidationsOnboarding(string $rut, string $certFile, string $certPass): array
    {
        return $this->post('/sii/getValidationsOnboarding', [
            'rut' => $rut,
            'certPfxFile' => $certFile,
            'certPfxPass' => $certPass,
        ]);
    }

    /**
     * Generic POST request to scraper
     */
    private function post(string $endpoint, array $data): array
    {
        $url = $this->baseUrl . $endpoint;

        try {
            $response = Http::timeout(180)
                ->post($url, $data);

            $body = $response->json();

            if (isset($body['errorCode'])) {
                Log::error('Scraper error', [
                    'endpoint' => $endpoint,
                    'errorCode' => $body['errorCode'],
                    'error' => $body['displayError'] ?? $body['error'] ?? 'Unknown',
                ]);

                throw new Exception(
                    $body['displayError'] ?? $body['error'] ?? 'Error del scraper',
                    0
                );
            }

            return $body['data'] ?? $body;
        } catch (Exception $e) {
            throw $e;
        } catch (\Throwable $e) {
            Log::error('Scraper connection error', [
                'endpoint' => $endpoint,
                'error' => $e->getMessage(),
            ]);
            throw new Exception("Error de conexión con el scraper: {$e->getMessage()}");
        }
    }
}
