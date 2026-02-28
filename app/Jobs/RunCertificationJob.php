<?php

namespace App\Jobs;

use App\Models\Certification;
use App\Services\CertificationStateMachine;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;
use Throwable;

class RunCertificationJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;
    public int $timeout = 300;

    public function __construct(
        public int $certificationId
    ) {
        $this->onQueue('certifications');
    }

    public function handle(CertificationStateMachine $stateMachine): void
    {
        $certification = Certification::find($this->certificationId);

        if (!$certification) {
            Log::warning("Certification {$this->certificationId} not found");
            return;
        }

        if ($certification->status === Certification::STATUS_RUNNING && $certification->is_running) {
            Log::info("Certification {$this->certificationId} is already running");
            return;
        }

        try {
            $stateMachine->start($certification);
        } catch (Throwable $e) {
            Log::error("Certification {$this->certificationId} unexpected error", [
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            $certification->update([
                'status' => Certification::STATUS_FAILED,
                'is_running' => false,
                'error_data' => $e->getMessage(),
                'error_count' => ($certification->error_count ?? 0) + 1,
            ]);
        }
    }

    public function failed(Throwable $e): void
    {
        Log::error("Certification job {$this->certificationId} failed permanently", [
            'error' => $e->getMessage(),
        ]);

        $certification = Certification::find($this->certificationId);

        if ($certification) {
            $certification->update([
                'status' => Certification::STATUS_FAILED,
                'is_running' => false,
                'error_data' => 'Job failed: ' . $e->getMessage(),
                'error_count' => ($certification->error_count ?? 0) + 1,
            ]);
        }
    }
}
