<?php

namespace App\SII\Certifications;

use App\SII\DteBuilder;
use App\SII\FolioReader;
use App\SII\XmlSigner;
use App\SII\SiiEnvironment;

/**
 * Basic Certification Set Builder
 * Migrated from: PACKAGE-SII-WASABIL/actions/certificationsBasicSet.php
 * and PACKAGE-SII-WASABIL/helpers/Certifications.php (createEnvioSetBasicNode)
 *
 * Generates the basic test set for SII certification.
 * Document types: 33 (Factura), 56 (Nota Débito), 61 (Nota Crédito)
 */
class BasicSetBuilder extends AbstractSetBuilder
{
    protected string $type = 'BASIC';
    protected array $dteTypes = [33, 56, 61];

    /**
     * Build the complete basic test set
     */
    public function build(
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

        // CASO 1: Factura con 2 items afectos
        $dteXmls[] = DteBuilder::buildDte([
            'Encabezado' => [
                'IdDoc' => ['TipoDTE' => 33, 'Folio' => $folios[33]['NroFolio']],
                'Emisor' => $this->buildEmisor($emisor),
                'Receptor' => $this->buildReceptorSII(),
            ],
            'Detalle' => [
                ['NmbItem' => 'Cajón AFECTO', 'QtyItem' => $detalleDte[33][0][0]['QtyItem'], 'PrcItem' => $detalleDte[33][0][0]['PrcItem']],
                ['NmbItem' => 'Relleno AFECTO', 'QtyItem' => $detalleDte[33][0][1]['QtyItem'], 'PrcItem' => $detalleDte[33][0][1]['PrcItem']],
            ],
            'Referencia' => ['TpoDocRef' => 'SET', 'FolioRef' => $caseTest . '-1', 'RazonRef' => 'CASO ' . $caseTest . '-1'],
        ], new FolioReader($folios[33]['xml']), $signer);

        // CASO 2: Factura con 3 items afectos
        $dteXmls[] = DteBuilder::buildDte([
            'Encabezado' => [
                'IdDoc' => ['TipoDTE' => 33, 'Folio' => $folios[33]['NroFolio'] + 1],
                'Emisor' => $this->buildEmisor($emisor),
                'Receptor' => $this->buildReceptorSII(),
            ],
            'Detalle' => [
                ['NmbItem' => 'Cajón AFECTO', 'QtyItem' => $detalleDte[33][1][0]['QtyItem'], 'PrcItem' => $detalleDte[33][1][0]['PrcItem']],
                ['NmbItem' => 'Relleno AFECTO', 'QtyItem' => $detalleDte[33][1][1]['QtyItem'], 'PrcItem' => $detalleDte[33][1][1]['PrcItem']],
                ['NmbItem' => 'Clavos AFECTO', 'QtyItem' => $detalleDte[33][1][2]['QtyItem'], 'PrcItem' => $detalleDte[33][1][2]['PrcItem']],
            ],
            'Referencia' => ['TpoDocRef' => 'SET', 'FolioRef' => $caseTest . '-2', 'RazonRef' => 'CASO ' . $caseTest . '-2'],
        ], new FolioReader($folios[33]['xml']), $signer);

        // CASO 3: Nota de Débito referenciando factura caso 1
        $dteXmls[] = DteBuilder::buildDte([
            'Encabezado' => [
                'IdDoc' => ['TipoDTE' => 56, 'Folio' => $folios[56]['NroFolio']],
                'Emisor' => $this->buildEmisor($emisor),
                'Receptor' => $this->buildReceptorSII(),
            ],
            'Detalle' => [
                ['NmbItem' => 'Cajón AFECTO', 'QtyItem' => $detalleDte[33][0][0]['QtyItem'], 'PrcItem' => $detalleDte[33][0][0]['PrcItem']],
            ],
            'Referencia' => [
                ['TpoDocRef' => 'SET', 'FolioRef' => $caseTest . '-3', 'RazonRef' => 'CASO ' . $caseTest . '-3'],
                ['TpoDocRef' => 33, 'FolioRef' => $folios[33]['NroFolio'], 'CodRef' => 3, 'RazonRef' => 'Corrige montos factura'],
            ],
        ], new FolioReader($folios[56]['xml']), $signer);

        // CASO 4: Nota de Crédito referenciando factura caso 2
        $dteXmls[] = DteBuilder::buildDte([
            'Encabezado' => [
                'IdDoc' => ['TipoDTE' => 61, 'Folio' => $folios[61]['NroFolio']],
                'Emisor' => $this->buildEmisor($emisor),
                'Receptor' => $this->buildReceptorSII(),
            ],
            'Detalle' => [
                ['NmbItem' => 'Cajón AFECTO', 'QtyItem' => $detalleDte[33][1][0]['QtyItem'], 'PrcItem' => $detalleDte[33][1][0]['PrcItem']],
            ],
            'Referencia' => [
                ['TpoDocRef' => 'SET', 'FolioRef' => $caseTest . '-4', 'RazonRef' => 'CASO ' . $caseTest . '-4'],
                ['TpoDocRef' => 33, 'FolioRef' => $folios[33]['NroFolio'] + 1, 'CodRef' => 1, 'RazonRef' => 'Anula factura'],
            ],
        ], new FolioReader($folios[61]['xml']), $signer);

        // Build EnvioDTE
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
