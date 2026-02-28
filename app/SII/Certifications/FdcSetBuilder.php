<?php

namespace App\SII\Certifications;

use App\SII\DteBuilder;
use App\SII\FolioReader;
use App\SII\XmlSigner;
use App\SII\SiiEnvironment;

/**
 * FDC (Factura de Compra) Certification Set Builder
 * Migrated from: PACKAGE-SII-WASABIL/actions/certificationsSendTestFdc.php
 * and PACKAGE-SII-WASABIL/helpers/DteSendSetTestService.php
 *
 * Document types: 46 (Factura de Compra), 56 (Nota Débito), 61 (Nota Crédito)
 */
class FdcSetBuilder extends AbstractSetBuilder
{
    protected string $type = 'FDC';
    protected array $dteTypes = [46, 56, 61];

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

        // CASO 1: Factura de Compra con 2 items
        $dteXmls[] = DteBuilder::buildDte([
            'Encabezado' => [
                'IdDoc' => ['TipoDTE' => 46, 'Folio' => $folios[46]['NroFolio']],
                'Emisor' => $this->buildEmisor($emisor),
                'Receptor' => $this->buildReceptorSII(),
            ],
            'Detalle' => [
                ['NmbItem' => 'Producto 1', 'QtyItem' => $detalleDte[46][0]['QtyItem'], 'PrcItem' => $detalleDte[46][0]['PrcItem'], 'CodImpAdic' => '15'],
                ['NmbItem' => 'Producto 2', 'QtyItem' => $detalleDte[46][1]['QtyItem'], 'PrcItem' => $detalleDte[46][1]['PrcItem'], 'CodImpAdic' => '15'],
            ],
            'Referencia' => [
                ['TpoDocRef' => 'SET', 'FolioRef' => $caseTest . '-1', 'RazonRef' => 'CASO ' . $caseTest . '-1'],
            ],
        ], new FolioReader($folios[46]['xml']), $signer);

        // CASO 2: Nota de Crédito para FDC
        $dteXmls[] = DteBuilder::buildDte([
            'Encabezado' => [
                'IdDoc' => ['TipoDTE' => 61, 'Folio' => $folios[61]['NroFolio']],
                'Emisor' => $this->buildEmisor($emisor),
                'Receptor' => $this->buildReceptorSII(),
            ],
            'Detalle' => [
                ['NmbItem' => 'Producto 1', 'QtyItem' => $detalleDte[46][0]['QtyItem'], 'PrcItem' => $detalleDte[46][0]['PrcItem']],
            ],
            'Referencia' => [
                ['TpoDocRef' => 'SET', 'FolioRef' => $caseTest . '-2', 'RazonRef' => 'CASO ' . $caseTest . '-2'],
                ['TpoDocRef' => 46, 'FolioRef' => $folios[46]['NroFolio'], 'CodRef' => 1, 'RazonRef' => 'Anula factura de compra'],
            ],
        ], new FolioReader($folios[61]['xml']), $signer);

        // CASO 3: Nota de Débito para FDC
        $dteXmls[] = DteBuilder::buildDte([
            'Encabezado' => [
                'IdDoc' => ['TipoDTE' => 56, 'Folio' => $folios[56]['NroFolio']],
                'Emisor' => $this->buildEmisor($emisor),
                'Receptor' => $this->buildReceptorSII(),
            ],
            'Detalle' => [
                ['NmbItem' => 'Producto 1', 'QtyItem' => $detalleDte[46][0]['QtyItem'], 'PrcItem' => $detalleDte[46][0]['PrcItem']],
            ],
            'Referencia' => [
                ['TpoDocRef' => 'SET', 'FolioRef' => $caseTest . '-3', 'RazonRef' => 'CASO ' . $caseTest . '-3'],
                ['TpoDocRef' => 46, 'FolioRef' => $folios[46]['NroFolio'], 'CodRef' => 3, 'RazonRef' => 'Corrige montos factura de compra'],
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
