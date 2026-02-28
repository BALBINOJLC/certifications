<?php

namespace App\Services;

use App\Models\Certification;
use App\Models\CertificationLog;
use App\Models\Company;
use App\SII\SiiEnvironment;
use Exception;
use Illuminate\Support\Facades\Log;

/**
 * Certification State Machine
 * Migrated from: wasabil-api CompanyCertificationService
 *
 * Manages the lifecycle of a certification process through multiple states/steps.
 * Each certification type has its own sequence of steps.
 */
class CertificationStateMachine
{
    private ScraperClient $scraper;
    private PfxService $pfxService;
    private FolioService $folioService;
    private CertificationRunner $runner;

    public function __construct(
        ScraperClient $scraper,
        PfxService $pfxService,
        FolioService $folioService,
        CertificationRunner $runner
    ) {
        $this->scraper = $scraper;
        $this->pfxService = $pfxService;
        $this->folioService = $folioService;
        $this->runner = $runner;
    }

    /**
     * Get steps for a certification type
     */
    public function getSteps(string $type): array
    {
        return match ($type) {
            Certification::TYPE_BASIC => [
                'CHECK_ENTERPRISE',
                'GET_FOLIOS',
                'OBTAIN_TEST_SET',
                'BUILD_SET',
                'SEND_SET',
                'DECLARE_ADVANCE',
                'DECLARE_CONFIRMATION',
                'INTERCHANGE_REQUEST',
                'INTERCHANGE_BUILD',
                'INTERCHANGE_UPLOAD',
                'UPLOAD_SAMPLES',
                'DECLARING_CERTIFICATION',
                'VERIFY_BOOKS',
                'COMPLETED',
            ],
            Certification::TYPE_FDC => [
                'CHECK_ENTERPRISE',
                'GET_FOLIOS',
                'OBTAIN_TXT_FDC',
                'BUILD_FDC_SET',
                'SEND_FDC_SET',
                'DECLARE_ADVANCE_FDC',
                'DECLARE_CONFIRMATION',
                'UPLOAD_SAMPLES',
                'DECLARING_CERTIFICATION',
                'VERIFY_BOOKS',
                'COMPLETED',
            ],
            Certification::TYPE_EXC, Certification::TYPE_BASIC_EXC => [
                'CHECK_ENTERPRISE',
                'GET_FOLIOS',
                'OBTAIN_TEST_SET',
                'BUILD_EXEMPT_SET',
                'SEND_SET',
                'DECLARE_ADVANCE',
                'DECLARE_CONFIRMATION',
                'DECLARING_CERTIFICATION',
                'COMPLETED',
            ],
            Certification::TYPE_GD => [
                'CHECK_ENTERPRISE',
                'GET_FOLIOS',
                'OBTAIN_TEST_SET',
                'BUILD_GUIDE_SET',
                'SEND_SET',
                'DECLARE_ADVANCE',
                'DECLARE_CONFIRMATION',
                'DECLARING_CERTIFICATION',
                'COMPLETED',
            ],
            Certification::TYPE_BE, Certification::TYPE_BE_EXC => [
                'CHECK_ENTERPRISE',
                'REQUEST_BILL_SET',
                'GET_FOLIOS',
                'BUILD_BOLETA_SET',
                'SEND_SET',
                'DECLARE_SET_BILL',
                'COMPLETED_BILLING',
                'COMPLETED',
            ],
            default => throw new Exception("Tipo de certificación no soportado: {$type}"),
        };
    }

    /**
     * Start a new certification
     */
    public function start(Certification $certification): void
    {
        $steps = $this->getSteps($certification->type);

        $certification->update([
            'status' => Certification::STATUS_RUNNING,
            'step' => 0,
            'total_steps' => count($steps),
            'is_running' => true,
            'started_at' => now(),
            'error_data' => null,
            'error_count' => 0,
        ]);

        $this->log($certification, 'STARTED', 'INIT', 'Certificación iniciada');

        $this->executeNextStep($certification);
    }

    /**
     * Retry a failed certification from current step
     */
    public function retry(Certification $certification): void
    {
        $certification->update([
            'status' => Certification::STATUS_RUNNING,
            'is_running' => true,
            'error_data' => null,
        ]);

        $this->log($certification, 'RETRYING', $this->getCurrentStepName($certification), 'Reintentando paso');

        $this->executeNextStep($certification);
    }

    /**
     * Execute the next step in the certification process (iterative)
     */
    public function executeNextStep(Certification $certification): void
    {
        $steps = $this->getSteps($certification->type);
        SiiEnvironment::set(SiiEnvironment::CERTIFICATION);

        while ($certification->step < count($steps)) {
            $currentStep = $certification->step;
            $stepName = $steps[$currentStep];

            try {
                $this->log($certification, 'PROCESSING', $stepName, "Ejecutando paso: {$stepName}");

                $result = $this->executeStep($certification, $stepName);

                // Save result and advance
                $resultData = $certification->result_data ?? [];
                $resultData[$stepName] = $result;

                $certification->update([
                    'step' => $currentStep + 1,
                    'result_data' => $resultData,
                ]);

                $this->log($certification, 'STEP_COMPLETED', $stepName, "Paso completado: {$stepName}");
            } catch (Exception $e) {
                $this->fail($certification, $stepName, $e);
                return;
            }
        }

        $this->complete($certification);
    }

    /**
     * Execute a specific step
     */
    private function executeStep(Certification $certification, string $step): mixed
    {
        $company = $certification->company;
        $certificate = $certification->certificate;
        $certFile = $this->pfxService->getPfxBase64($certificate);
        $certPass = $certificate->pfx_password;
        $rut = $company->rut;

        return match ($step) {
            'CHECK_ENTERPRISE' => $this->scraper->hasEnterpriseActive($rut, $certFile, $certPass),
            'GET_FOLIOS' => $this->runner->getFolios($certification, $certFile, $certPass),
            'OBTAIN_TEST_SET' => $this->scraper->obtainTxtFdc($rut, $certFile, $certPass, 'basic'),
            'OBTAIN_TXT_FDC' => $this->scraper->obtainTxtFdc($rut, $certFile, $certPass, 'fdc'),
            'BUILD_SET', 'BUILD_FDC_SET', 'BUILD_EXEMPT_SET', 'BUILD_GUIDE_SET', 'BUILD_BOLETA_SET'
                => $this->runner->buildSet($certification, $certFile, $certPass),
            'SEND_SET', 'SEND_FDC_SET' => $this->runner->sendSet($certification, $certFile, $certPass),
            'DECLARE_ADVANCE' => $this->runner->declareAdvance($certification, $certFile, $certPass),
            'DECLARE_ADVANCE_FDC' => $this->runner->declareAdvanceFdc($certification, $certFile, $certPass),
            'DECLARE_CONFIRMATION' => $this->runner->declareConfirmation($certification, $certFile, $certPass),
            'INTERCHANGE_REQUEST' => $this->scraper->requestInterchangeSet($rut, $certFile, $certPass),
            'INTERCHANGE_BUILD' => $this->runner->buildInterchange($certification, $certFile, $certPass),
            'INTERCHANGE_UPLOAD' => $this->runner->uploadInterchange($certification, $certFile, $certPass),
            'UPLOAD_SAMPLES' => $this->runner->uploadSamples($certification, $certFile, $certPass),
            'DECLARING_CERTIFICATION' => $this->runner->declareCertification($certification, $certFile, $certPass),
            'VERIFY_BOOKS' => $this->scraper->verificationsBooks($rut, $certFile, $certPass),
            'REQUEST_BILL_SET' => $this->scraper->requestElectronicBillSet($rut, $certFile, $certPass),
            'DECLARE_SET_BILL' => $this->runner->declareSetBill($certification, $certFile, $certPass),
            'COMPLETED_BILLING' => $this->runner->completeBilling($certification, $certFile, $certPass),
            'COMPLETED' => ['message' => 'Certificación completada'],
            default => throw new Exception("Paso no implementado: {$step}"),
        };
    }

    private function complete(Certification $certification): void
    {
        $certification->update([
            'status' => Certification::STATUS_COMPLETED,
            'is_running' => false,
            'completed_at' => now(),
        ]);

        $this->log($certification, 'COMPLETED', 'FINAL', 'Certificación completada exitosamente');
    }

    private function fail(Certification $certification, string $step, Exception $e): void
    {
        Log::error('Certification step failed', [
            'certification_id' => $certification->id,
            'step' => $step,
            'error' => $e->getMessage(),
        ]);

        $certification->update([
            'status' => Certification::STATUS_FAILED,
            'is_running' => false,
            'error_data' => $e->getMessage(),
            'error_count' => $certification->error_count + 1,
        ]);

        $this->log($certification, 'FAILED', $step, $e->getMessage(), ['trace' => $e->getTraceAsString()]);
    }

    private function getCurrentStepName(Certification $certification): string
    {
        $steps = $this->getSteps($certification->type);
        return $steps[$certification->step] ?? 'UNKNOWN';
    }

    private function log(Certification $certification, string $status, string $step, string $message, ?array $data = null): void
    {
        CertificationLog::create([
            'certification_id' => $certification->id,
            'status' => $status,
            'step' => $step,
            'message' => $message,
            'data' => $data,
        ]);
    }

    /**
     * Run all pending certifications (for cron job)
     */
    public function runPending(): int
    {
        $pending = Certification::where('status', Certification::STATUS_PENDING)
            ->where('is_running', false)
            ->get();

        $count = 0;
        foreach ($pending as $certification) {
            $this->start($certification);
            $count++;
        }

        return $count;
    }
}
