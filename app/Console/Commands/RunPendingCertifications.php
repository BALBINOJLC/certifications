<?php

namespace App\Console\Commands;

use App\Services\CertificationStateMachine;
use Illuminate\Console\Command;

class RunPendingCertifications extends Command
{
    protected $signature = 'certifications:run-pending';
    protected $description = 'Ejecutar certificaciones pendientes de empresas';

    public function handle(CertificationStateMachine $stateMachine): int
    {
        $this->info('Buscando certificaciones pendientes...');

        $count = $stateMachine->runPending();

        $this->info("Se procesaron {$count} certificaciones pendientes.");

        return Command::SUCCESS;
    }
}
