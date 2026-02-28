<?php

namespace App\SII\Certifications;

/**
 * Abstract base class for all certification set builders.
 * Provides common methods for building emisor and receptor data.
 */
abstract class AbstractSetBuilder
{
    protected string $type;
    protected array $dteTypes = [];

    public function getType(): string
    {
        return $this->type;
    }

    public function getDteTypes(): array
    {
        return $this->dteTypes;
    }

    protected function buildEmisor(array $emisor): array
    {
        return [
            'RUTEmisor' => $emisor['RUTEmisor'],
            'RznSoc' => $emisor['RznSoc'],
            'GiroEmis' => $emisor['GiroEmis'] ?? 'SERVICIOS DE TECNOLOGIA',
            'Acteco' => $emisor['Acteco'] ?? 620100,
            'DirOrigen' => $emisor['DirOrigen'] ?? 'DIRECCION EMPRESA',
            'CmnaOrigen' => $emisor['CmnaOrigen'] ?? 'SANTIAGO',
        ];
    }

    protected function buildReceptorSII(): array
    {
        return [
            'RUTRecep' => '60803000-K',
            'RznSocRecep' => 'Servicio de Impuestos Internos',
            'GiroRecep' => 'Gobierno',
            'DirRecep' => 'Alonso Ovalle 680',
            'CmnaRecep' => 'Santiago Centro',
            'CiudadRecep' => 'Santiago',
        ];
    }

    protected function buildReceptorCustom(array $receptor): array
    {
        return [
            'RUTRecep' => $receptor['RUTRecep'] ?? '60803000-K',
            'RznSocRecep' => $receptor['RznSocRecep'] ?? 'Servicio de Impuestos Internos',
            'GiroRecep' => $receptor['GiroRecep'] ?? 'Gobierno',
            'DirRecep' => $receptor['DirRecep'] ?? 'Alonso Ovalle 680',
            'CmnaRecep' => $receptor['CmnaRecep'] ?? 'Santiago',
        ];
    }
}
