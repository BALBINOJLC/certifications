<?php

namespace App\Console\Commands;

use App\Services\PfxService;
use Illuminate\Console\Command;

class CheckCertificateExpiration extends Command
{
    protected $signature = 'certifications:check-expiration';
    protected $description = 'Verificar expiración de certificados PFX';

    public function handle(PfxService $pfxService): int
    {
        $this->info('Verificando certificados próximos a vencer...');

        $expiring = $pfxService->checkExpirations();

        if (empty($expiring)) {
            $this->info('Todos los certificados están vigentes.');
            return Command::SUCCESS;
        }

        $this->table(
            ['Empresa', 'RUT', 'Titular', 'Vence', 'Días restantes', 'Expirado'],
            collect($expiring)->map(fn($cert) => [
                $cert['company'],
                $cert['rut'],
                $cert['owner'],
                $cert['expires_at'],
                $cert['days_left'],
                $cert['is_expired'] ? 'SI' : 'NO',
            ])
        );

        return Command::SUCCESS;
    }
}
