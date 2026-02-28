<?php

namespace App\Services;

use App\Models\Certification;
use App\SII\Certifications\BasicSetBuilder;
use App\SII\Certifications\BoletaSetBuilder;
use App\SII\Certifications\ExemptSetBuilder;
use App\SII\Certifications\FdcSetBuilder;
use App\SII\Certifications\GuideSetBuilder;
use App\SII\Certifications\InterchangeBuilder;
use App\SII\SiiApiClient;
use App\SII\SiiEnvironment;
use App\SII\TokenService;
use App\SII\XmlSigner;
use Exception;

/**
 * Certification Runner
 * Migrated from: wasabil-api SIIApiCertificationsService
 *
 * Executes the specific operations for each certification step:
 * building XML sets, sending to SII, declaring advances, etc.
 */
class CertificationRunner
{
    private ScraperClient $scraper;
    private FolioService $folioService;
    private PfxService $pfxService;

    public function __construct(ScraperClient $scraper, FolioService $folioService, PfxService $pfxService)
    {
        $this->scraper = $scraper;
        $this->folioService = $folioService;
        $this->pfxService = $pfxService;
    }

    /**
     * Get folios for the certification DTE types
     */
    public function getFolios(Certification $certification, string $certFile, string $certPass): array
    {
        $company = $certification->company;
        $dteTypes = $certification->getDteTypes();
        $rut = $company->rut;

        // Request folios from SII via scraper
        $dteContents = [];
        foreach ($dteTypes as $type) {
            $dteContents[] = ['docType' => $type];
        }

        $result = $this->scraper->obtainFoliosCertifications(
            $rut,
            $certFile,
            $certPass,
            $dteContents,
            $dteTypes,
            'create'
        );

        // Store folios
        if (isset($result['folios'])) {
            foreach ($result['folios'] as $folioData) {
                if (isset($folioData['xml'])) {
                    $this->folioService->storeFromCafXml($company, $folioData['xml']);
                }
            }
        }

        // Save folios data to certification
        $certification->update(['folios_data' => $result]);

        return $result;
    }

    /**
     * Build the test set XML
     */
    public function buildSet(Certification $certification, string $certFile, string $certPass): array
    {
        $company = $certification->company;
        $certificate = $certification->certificate;
        $signer = XmlSigner::fromBase64($certFile, $certPass);
        $dteTypes = $certification->getDteTypes();
        $folios = $this->folioService->getFoliosForCertification($company, $dteTypes);

        // Get test set data from result_data (obtained in OBTAIN_TEST_SET step)
        $testSetData = $certification->result_data['OBTAIN_TEST_SET']
            ?? $certification->result_data['OBTAIN_TXT_FDC']
            ?? [];

        $detalleDte = $testSetData['detalleDte'] ?? [];
        $caseTest = $testSetData['caseTest'] ?? '0000000';

        $emisor = [
            'RUTEmisor' => $company->rut,
            'RznSoc' => $company->razon_social,
            'GiroEmis' => $company->giro,
            'Acteco' => $company->codigo_actividad,
            'DirOrigen' => $company->direccion,
            'CmnaOrigen' => $company->comuna,
        ];

        $fchResol = $company->resolution_date?->format('Y-m-d') ?? date('Y-m-d');
        $nroResol = $company->resolution_number ?? 0;

        $builder = match ($certification->type) {
            Certification::TYPE_BASIC, Certification::TYPE_BASIC_EXC => new BasicSetBuilder(),
            Certification::TYPE_FDC => new FdcSetBuilder(),
            Certification::TYPE_EXC => new ExemptSetBuilder(),
            Certification::TYPE_GD => new GuideSetBuilder(),
            Certification::TYPE_BE, Certification::TYPE_BE_EXC => new BoletaSetBuilder(),
            default => throw new Exception("Builder no disponible para: {$certification->type}"),
        };

        $xml = $builder->build($emisor, $folios, $detalleDte, $caseTest, $fchResol, $nroResol, $signer);

        return ['xml' => base64_encode($xml), 'type' => $certification->type];
    }

    /**
     * Send test set to SII
     */
    public function sendSet(Certification $certification, string $certFile, string $certPass): array
    {
        SiiEnvironment::set(SiiEnvironment::CERTIFICATION);

        $buildResult = $certification->result_data['BUILD_SET']
            ?? $certification->result_data['BUILD_FDC_SET']
            ?? $certification->result_data['BUILD_EXEMPT_SET']
            ?? $certification->result_data['BUILD_GUIDE_SET']
            ?? $certification->result_data['BUILD_BOLETA_SET']
            ?? null;

        if (!$buildResult || !isset($buildResult['xml'])) {
            throw new Exception('No se encontró el XML del set de pruebas');
        }

        $xml = base64_decode($buildResult['xml']);
        $token = TokenService::getToken(base64_decode($certFile), $certPass);

        $result = SiiApiClient::uploadDte(
            $xml,
            $token,
            $certification->company->rut,
            $this->pfxService->getSigner($certification->certificate)->getOwnerRut()
        );

        if (!$result['success']) {
            $errorMsg = $result['error'] ?? json_encode($result);
            throw new Exception("Error al enviar set al SII: {$errorMsg}");
        }

        return $result;
    }

    /**
     * Declare advance for basic set
     */
    public function declareAdvance(Certification $certification, string $certFile, string $certPass): array
    {
        $sendResult = $certification->result_data['SEND_SET'] ?? null;
        $trackId = $sendResult['trackId'] ?? null;

        if (!$trackId) {
            throw new Exception('No se encontró el trackId del envío');
        }

        return $this->scraper->declareAdvanceBasicSet(
            $certification->company->rut,
            [$trackId],
            $certFile,
            $certPass
        );
    }

    /**
     * Declare advance for FDC set
     */
    public function declareAdvanceFdc(Certification $certification, string $certFile, string $certPass): array
    {
        $sendResult = $certification->result_data['SEND_FDC_SET'] ?? $certification->result_data['SEND_SET'] ?? null;
        $trackId = $sendResult['trackId'] ?? null;

        if (!$trackId) {
            throw new Exception('No se encontró el trackId del envío FDC');
        }

        return $this->scraper->declareAdvanceFdcSet(
            $certification->company->rut,
            $trackId,
            $certFile,
            $certPass
        );
    }

    /**
     * Declare confirmation
     */
    public function declareConfirmation(Certification $certification, string $certFile, string $certPass): array
    {
        $sendResult = $certification->result_data['SEND_SET'] ?? $certification->result_data['SEND_FDC_SET'] ?? null;
        $trackId = $sendResult['trackId'] ?? null;

        return $this->scraper->declareButtonForConfirmation(
            $certification->company->rut,
            $trackId,
            $certFile,
            $certPass
        );
    }

    public function buildInterchange(Certification $certification, string $certFile, string $certPass): array
    {
        $interchangeData = $certification->result_data['INTERCHANGE_REQUEST'] ?? [];
        $signer = XmlSigner::fromBase64($certFile, $certPass);
        $builder = new InterchangeBuilder();

        $documents = $interchangeData['documents'] ?? [];
        $rutEmisor = $interchangeData['rutEmisor'] ?? '';
        $rut = $certification->company->rut;

        $recepcion = $builder->buildRecepcionDte($rutEmisor, $rut, $documents, $signer);
        $recibos = $builder->buildEnvioRecibos($rutEmisor, $rut, $documents, $signer);
        $resultado = $builder->buildResultadoDte($rutEmisor, $rut, $documents, $signer);

        return [
            'recepcion' => base64_encode($recepcion),
            'recibos' => base64_encode($recibos),
            'resultado' => base64_encode($resultado),
        ];
    }

    public function uploadInterchange(Certification $certification, string $certFile, string $certPass): array
    {
        $interchangeFiles = $certification->result_data['INTERCHANGE_BUILD'] ?? [];

        return $this->scraper->uploadInterchangeSet(
            $certification->company->rut,
            $certFile,
            $certPass,
            $interchangeFiles
        );
    }

    public function uploadSamples(Certification $certification, string $certFile, string $certPass): array
    {
        // This step uploads PDF samples - simplified for now
        return ['message' => 'Samples upload step - requires PDF generation'];
    }

    public function declareCertification(Certification $certification, string $certFile, string $certPass): array
    {
        $typeSet = match ($certification->type) {
            Certification::TYPE_BASIC => 'basic',
            Certification::TYPE_FDC => 'fdc',
            Certification::TYPE_EXC, Certification::TYPE_BASIC_EXC => 'exempt',
            Certification::TYPE_GD => 'guide',
            default => 'basic',
        };

        return $this->scraper->declaringCertification(
            $certification->company->rut,
            $certFile,
            $certPass,
            $typeSet
        );
    }

    public function declareSetBill(Certification $certification, string $certFile, string $certPass): array
    {
        $sendResult = $certification->result_data['SEND_SET'] ?? null;
        $trackId = $sendResult['trackId'] ?? null;

        return $this->scraper->declareButtonForConfirmation(
            $certification->company->rut,
            $trackId,
            $certFile,
            $certPass
        );
    }

    public function completeBilling(Certification $certification, string $certFile, string $certPass): array
    {
        return $this->scraper->declaringCertification(
            $certification->company->rut,
            $certFile,
            $certPass,
            'boleta'
        );
    }
}
