<?php

namespace App\SII\Certifications;

use App\SII\DteBuilder;
use App\SII\FolioReader;
use App\SII\XmlSigner;
use App\SII\SiiEnvironment;

/**
 * Boleta Electrónica Certification Set Builder
 * Migrated from: PACKAGE-SII-WASABIL/actions/certificationsBe.php + certificationsBeExenta.php
 *
 * Document types: 39 (Boleta Electrónica), 41 (Boleta Exenta Electrónica)
 */
class BoletaSetBuilder extends AbstractSetBuilder
{
    protected string $type = 'BE';
    protected array $dteTypes = [39, 41];

    public function buildBoleta(
        array $emisor,
        array $folios,
        array $detalleDte,
        string $caseTest,
        string $fchResol,
        int $nroResol,
        XmlSigner $signer
    ): string {
        SiiEnvironment::set(SiiEnvironment::CERTIFICATION);

        $dteXmls = [];

        // Boleta Electrónica afecta
        $dteXmls[] = DteBuilder::buildDte([
            'Encabezado' => [
                'IdDoc' => ['TipoDTE' => 39, 'Folio' => $folios[39]['NroFolio']],
                'Emisor' => $this->buildEmisor($emisor),
                'Receptor' => [
                    'RUTRecep' => '66666666-6',
                    'RznSocRecep' => 'Consumidor Final',
                    'DirRecep' => 'Santiago',
                    'CmnaRecep' => 'Santiago',
                ],
            ],
            'Detalle' => [
                ['NmbItem' => 'Producto Boleta 1', 'QtyItem' => $detalleDte[39][0]['QtyItem'] ?? 1, 'PrcItem' => $detalleDte[39][0]['PrcItem'] ?? 1000],
            ],
            'Referencia' => ['TpoDocRef' => 'SET', 'FolioRef' => $caseTest . '-1', 'RazonRef' => 'CASO ' . $caseTest . '-1'],
        ], new FolioReader($folios[39]['xml']), $signer);

        return DteBuilder::buildEnvioDte(
            $dteXmls,
            $emisor['RUTEmisor'],
            $signer->getOwnerRut(),
            $fchResol,
            $nroResol,
            $signer
        );
    }

    public function buildBoletaExenta(
        array $emisor,
        array $folios,
        array $detalleDte,
        string $caseTest,
        string $fchResol,
        int $nroResol,
        XmlSigner $signer
    ): string {
        SiiEnvironment::set(SiiEnvironment::CERTIFICATION);

        $dteXmls = [];

        // Boleta Electrónica exenta
        $dteXmls[] = DteBuilder::buildDte([
            'Encabezado' => [
                'IdDoc' => ['TipoDTE' => 41, 'Folio' => $folios[41]['NroFolio']],
                'Emisor' => $this->buildEmisor($emisor),
                'Receptor' => [
                    'RUTRecep' => '66666666-6',
                    'RznSocRecep' => 'Consumidor Final',
                    'DirRecep' => 'Santiago',
                    'CmnaRecep' => 'Santiago',
                ],
            ],
            'Detalle' => [
                ['NmbItem' => 'Producto Exento', 'QtyItem' => $detalleDte[41][0]['QtyItem'] ?? 1, 'PrcItem' => $detalleDte[41][0]['PrcItem'] ?? 500, 'IndExe' => 1],
            ],
            'Referencia' => ['TpoDocRef' => 'SET', 'FolioRef' => $caseTest . '-1', 'RazonRef' => 'CASO ' . $caseTest . '-1'],
        ], new FolioReader($folios[41]['xml']), $signer);

        return DteBuilder::buildEnvioDte(
            $dteXmls,
            $emisor['RUTEmisor'],
            $signer->getOwnerRut(),
            $fchResol,
            $nroResol,
            $signer
        );
    }
}
