<?php

namespace App\SII\Certifications;

use App\SII\DteBuilder;
use App\SII\FolioReader;
use App\SII\XmlSigner;
use App\SII\SiiEnvironment;

/**
 * Exempt Invoice Certification Set Builder
 * Migrated from: PACKAGE-SII-WASABIL/actions/certificationsExcSet.php
 *
 * Document types: 34 (Factura Exenta), 56 (Nota Débito), 61 (Nota Crédito)
 */
class ExemptSetBuilder extends AbstractSetBuilder
{
    protected string $type = 'EXC';
    protected array $dteTypes = [34, 56, 61];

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

        // CASO 1: Factura exenta
        $dteXmls[] = DteBuilder::buildDte([
            'Encabezado' => [
                'IdDoc' => ['TipoDTE' => 34, 'Folio' => $folios[34]['NroFolio']],
                'Emisor' => $this->buildEmisor($emisor),
                'Receptor' => $this->buildReceptorSII(),
            ],
            'Detalle' => [
                ['NmbItem' => 'Producto Exento 1', 'QtyItem' => $detalleDte[34][0][0]['QtyItem'], 'PrcItem' => $detalleDte[34][0][0]['PrcItem'], 'IndExe' => 1],
                ['NmbItem' => 'Producto Exento 2', 'QtyItem' => $detalleDte[34][0][1]['QtyItem'], 'PrcItem' => $detalleDte[34][0][1]['PrcItem'], 'IndExe' => 1],
            ],
            'Referencia' => ['TpoDocRef' => 'SET', 'FolioRef' => $caseTest . '-1', 'RazonRef' => 'CASO ' . $caseTest . '-1'],
        ], new FolioReader($folios[34]['xml']), $signer);

        // CASO 2: Nota de Crédito exenta
        $dteXmls[] = DteBuilder::buildDte([
            'Encabezado' => [
                'IdDoc' => ['TipoDTE' => 61, 'Folio' => $folios[61]['NroFolio']],
                'Emisor' => $this->buildEmisor($emisor),
                'Receptor' => $this->buildReceptorSII(),
            ],
            'Detalle' => [
                ['NmbItem' => 'Producto Exento 1', 'QtyItem' => $detalleDte[34][0][0]['QtyItem'], 'PrcItem' => $detalleDte[34][0][0]['PrcItem'], 'IndExe' => 1],
            ],
            'Referencia' => [
                ['TpoDocRef' => 'SET', 'FolioRef' => $caseTest . '-2', 'RazonRef' => 'CASO ' . $caseTest . '-2'],
                ['TpoDocRef' => 34, 'FolioRef' => $folios[34]['NroFolio'], 'CodRef' => 1, 'RazonRef' => 'Anula factura exenta'],
            ],
        ], new FolioReader($folios[61]['xml']), $signer);

        // CASO 3: Nota de Débito exenta
        $dteXmls[] = DteBuilder::buildDte([
            'Encabezado' => [
                'IdDoc' => ['TipoDTE' => 56, 'Folio' => $folios[56]['NroFolio']],
                'Emisor' => $this->buildEmisor($emisor),
                'Receptor' => $this->buildReceptorSII(),
            ],
            'Detalle' => [
                ['NmbItem' => 'Producto Exento 1', 'QtyItem' => $detalleDte[34][0][0]['QtyItem'], 'PrcItem' => $detalleDte[34][0][0]['PrcItem'], 'IndExe' => 1],
            ],
            'Referencia' => [
                ['TpoDocRef' => 'SET', 'FolioRef' => $caseTest . '-3', 'RazonRef' => 'CASO ' . $caseTest . '-3'],
                ['TpoDocRef' => 34, 'FolioRef' => $folios[34]['NroFolio'], 'CodRef' => 3, 'RazonRef' => 'Corrige montos factura exenta'],
            ],
        ], new FolioReader($folios[56]['xml']), $signer);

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
